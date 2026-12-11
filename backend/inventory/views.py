from django.db import transaction
from django.db.models import F, Q
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.permissions import (
    IsAdminOrReadOnly,
    IsAdminRole,
    IsGoodsReceiverOrAbove,
    IsOwnerOrManager,
    get_user_shop_id,
    is_admin_user,
    record_audit,
)
from .models import Category, Product, PurchaseOrder, StockMovement, Supplier
from .serializers import (
    CategorySerializer,
    ProductSerializer,
    PurchaseOrderSerializer,
    StockMovementSerializer,
    SupplierSerializer,
)


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'phone', 'email']


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'description']

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {'detail': 'Cannot delete category that still has products assigned.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.select_related('category', 'supplier', 'shop').filter(is_active=True)
    serializer_class = ProductSerializer
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'sku', 'barcode', 'description']
    ordering_fields = ['name', 'stock_quantity', 'selling_price', 'created_at']

    def get_queryset(self):
        qs = super().get_queryset()
        if not is_admin_user(self.request.user):
            shop_id = get_user_shop_id(self.request.user)
            if shop_id:
                qs = qs.filter(Q(shop_id=shop_id) | Q(shop__isnull=True))
        elif not self.request.user.is_superuser:
            qs = qs.filter(Q(shop__owner=self.request.user) | Q(shop__isnull=True))
            shop_id = self.request.query_params.get('shop')
            if shop_id:
                qs = qs.filter(shop_id=shop_id)
        category_id = self.request.query_params.get('category')
        if category_id:
            qs = qs.filter(category_id=category_id)
        low_stock = self.request.query_params.get('low_stock')
        if low_stock and low_stock.lower() == 'true':
            qs = qs.filter(stock_quantity__lte=F('reorder_level'))
        barcode = self.request.query_params.get('barcode')
        if barcode:
            qs = qs.filter(barcode=barcode)
        return qs

    def perform_create(self, serializer):
        product = serializer.save()
        if product.stock_quantity > 0:
            StockMovement.objects.create(
                product=product,
                user=self.request.user,
                movement_type=StockMovement.MovementType.PURCHASE,
                quantity=product.stock_quantity,
                previous_quantity=0,
                new_quantity=product.stock_quantity,
                reference='INITIAL',
                note='Initial stock on product creation',
            )
        record_audit(self.request.user, 'PRODUCT_CREATE', f'product:{product.id}', {'sku': product.sku}, self.request)

    def perform_destroy(self, instance):
        sku = instance.sku
        pid = instance.id
        try:
            instance.delete()
            record_audit(self.request.user, 'PRODUCT_DELETE', f'product:{pid}', {'sku': sku}, self.request)
        except ProtectedError:
            instance.is_active = False
            instance.save(update_fields=['is_active', 'updated_at'])
            record_audit(self.request.user, 'PRODUCT_ARCHIVE', f'product:{pid}', {'sku': sku}, self.request)

    @action(detail=True, methods=['post'], url_path='adjust-stock', permission_classes=[IsAdminRole])
    @transaction.atomic
    def adjust_stock(self, request, pk=None):
        product = Product.objects.select_for_update().get(pk=pk, is_active=True)
        try:
            delta = int(request.data.get('quantity', 0))
        except (TypeError, ValueError):
            return Response({'detail': 'Valid integer quantity is required.'}, status=status.HTTP_400_BAD_REQUEST)

        movement_type = request.data.get('movement_type', StockMovement.MovementType.ADJUSTMENT)
        if movement_type not in dict(StockMovement.MovementType.choices):
            return Response({'detail': 'Invalid movement_type.'}, status=status.HTTP_400_BAD_REQUEST)

        prev_qty = product.stock_quantity
        new_qty = prev_qty + delta
        if new_qty < 0:
            return Response({'detail': 'Stock cannot become negative.'}, status=status.HTTP_400_BAD_REQUEST)

        product.stock_quantity = new_qty
        product.save(update_fields=['stock_quantity', 'updated_at'])
        movement = StockMovement.objects.create(
            product=product,
            user=request.user,
            movement_type=movement_type,
            quantity=delta,
            previous_quantity=prev_qty,
            new_quantity=new_qty,
            reference=str(request.data.get('reference', 'MANUAL')),
            note=str(request.data.get('note', '')),
        )
        record_audit(
            request.user,
            'STOCK_ADJUST',
            f'product:{product.id}',
            {'delta': delta, 'prev': prev_qty, 'new': new_qty},
            request,
        )
        return Response(StockMovementSerializer(movement).data, status=status.HTTP_201_CREATED)


class StockMovementViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = StockMovement.objects.select_related('product', 'user').all()
    serializer_class = StockMovementSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [filters.SearchFilter]
    search_fields = ['product__name', 'product__sku', 'reference', 'user__username']


class PurchaseOrderViewSet(viewsets.ModelViewSet):
    queryset = PurchaseOrder.objects.select_related('supplier', 'shop', 'created_by').prefetch_related('items__product').all()
    serializer_class = PurchaseOrderSerializer
    permission_classes = [IsGoodsReceiverOrAbove]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.user.is_superuser:
            shop_id = self.request.query_params.get('shop')
            return qs.filter(shop_id=shop_id) if shop_id else qs
        if is_admin_user(self.request.user):
            qs = qs.filter(Q(shop__owner=self.request.user) | Q(shop__isnull=True))
            shop_id = self.request.query_params.get('shop')
            return qs.filter(shop_id=shop_id) if shop_id else qs
        shop_id = get_user_shop_id(self.request.user)
        return qs.filter(shop_id=shop_id) if shop_id else qs

    @action(detail=True, methods=['post'], permission_classes=[IsGoodsReceiverOrAbove])
    @transaction.atomic
    def receive(self, request, pk=None):
        po = PurchaseOrder.objects.select_for_update().get(pk=pk)
        if po.status == PurchaseOrder.Status.RECEIVED:
            return Response({'detail': 'Purchase order has already been received.'}, status=status.HTTP_400_BAD_REQUEST)
        if po.status == PurchaseOrder.Status.CANCELLED:
            return Response({'detail': 'Cancelled purchase orders cannot be received.'}, status=status.HTTP_400_BAD_REQUEST)

        for item in po.items.select_related('product').all():
            product = Product.objects.select_for_update().get(pk=item.product_id)
            prev_qty = product.stock_quantity
            new_qty = prev_qty + item.quantity
            product.stock_quantity = new_qty
            product.save(update_fields=['stock_quantity', 'updated_at'])
            StockMovement.objects.create(
                product=product,
                user=request.user,
                movement_type=StockMovement.MovementType.PURCHASE,
                quantity=item.quantity,
                previous_quantity=prev_qty,
                new_quantity=new_qty,
                reference=po.po_number,
                note=f'Received from {po.supplier.name}',
            )

        po.status = PurchaseOrder.Status.RECEIVED
        po.received_at = timezone.now()
        po.save(update_fields=['status', 'received_at'])
        record_audit(request.user, 'PO_RECEIVE', f'po:{po.id}', {'po_number': po.po_number}, request)
        return Response(PurchaseOrderSerializer(po).data)
