from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.shortcuts import get_object_or_404, render
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import StoreSettings
from accounts.permissions import (
    IsGoodsReceiverOrAbove,
    get_user_role,
    get_user_shop_id,
    is_admin_user,
    record_audit,
)
from inventory.models import Product, StockMovement
from .models import Customer, Sale
from .serializers import CustomerSerializer, SaleSerializer


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'phone', 'email']

    @action(detail=True, methods=['get'], url_path='sales')
    def purchase_history(self, request, pk=None):
        customer = self.get_object()
        qs = Sale.objects.filter(customer=customer).prefetch_related('items__product', 'mpesa_payments')
        if not is_admin_user(request.user):
            qs = qs.filter(user=request.user)
        serializer = SaleSerializer(qs, many=True)
        return Response(serializer.data)


class SaleViewSet(viewsets.ModelViewSet):
    queryset = Sale.objects.select_related('user', 'customer').prefetch_related(
        'items__product', 'mpesa_payments'
    ).all()
    serializer_class = SaleSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'post', 'head', 'options']
    filter_backends = [filters.SearchFilter]
    search_fields = ['receipt_number', 'customer__name', 'customer__phone']

    def get_queryset(self):
        qs = super().get_queryset()
        role = get_user_role(self.request.user)
        if role == 'ADMIN':
            shop_id = self.request.query_params.get('shop')
            if shop_id:
                qs = qs.filter(shop_id=shop_id)
        elif role == 'MANAGER':
            shop_id = get_user_shop_id(self.request.user)
            qs = qs.filter(shop_id=shop_id) if shop_id else qs.filter(user=self.request.user)
        else:
            qs = qs.filter(user=self.request.user)

        params = self.request.query_params
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        if params.get('payment_method'):
            qs = qs.filter(payment_method=params['payment_method'])
        if params.get('cashier') and is_admin_user(self.request.user):
            qs = qs.filter(user_id=params['cashier'])
        if params.get('date_from'):
            qs = qs.filter(created_at__date__gte=params['date_from'])
        if params.get('date_to'):
            qs = qs.filter(created_at__date__lte=params['date_to'])
        return qs

    def perform_create(self, serializer):
        sale = serializer.save()
        record_audit(
            self.request.user,
            'SALE_CREATE',
            f'sale:{sale.id}',
            {'receipt_number': sale.receipt_number, 'payment_method': sale.payment_method, 'status': sale.status},
            self.request,
        )

    @action(detail=True, methods=['get'], url_path='receipt-html')
    def receipt_html(self, request, pk=None):
        sale = self.get_object()
        mpesa_payment = sale.mpesa_payments.filter(status__in=['success', 'completed']).first()
        return render(
            request,
            'receipts/receipt.html',
            {
                'sale': sale,
                'store': StoreSettings.get_solo(),
                'mpesa_receipt': mpesa_payment.mpesa_receipt_number if mpesa_payment else '',
            },
        )

    @action(detail=True, methods=['get'], url_path='invoice-html')
    def invoice_html(self, request, pk=None):
        sale = self.get_object()
        mpesa_payment = sale.mpesa_payments.filter(status__in=['success', 'completed']).first()
        return render(
            request,
            'receipts/invoice.html',
            {
                'sale': sale,
                'store': StoreSettings.get_solo(),
                'mpesa_receipt': mpesa_payment.mpesa_receipt_number if mpesa_payment else '',
            },
        )

    @action(detail=True, methods=['post'], url_path='email-receipt')
    def email_receipt(self, request, pk=None):
        sale = self.get_object()
        recipient = str(request.data.get('email') or (sale.customer.email if sale.customer else '')).strip()
        if not recipient:
            return Response({'detail': 'Customer email address is required.'}, status=status.HTTP_400_BAD_REQUEST)

        store = StoreSettings.get_solo()
        lines = [
            f'{store.business_name} - Digital Receipt',
            f'Receipt No: {sale.receipt_number}',
            f'Date: {sale.created_at.strftime("%Y-%m-%d %H:%M")}',
            f'Payment Method: {sale.payment_method.upper()}',
            '',
            'Items:',
        ]
        for item in sale.items.select_related('product').all():
            lines.append(f'- {item.product.name} x{item.quantity} @ {item.unit_price:.2f} = {item.line_total:.2f}')
        lines.append('')
        lines.append(f'Total Paid: {store.currency} {sale.total:.2f}')
        lines.append(store.receipt_footer)

        send_mail(
            subject=f'{store.business_name} Receipt {sale.receipt_number}',
            message='\n'.join(lines),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[recipient],
            fail_silently=False,
        )
        return Response({'detail': f'Receipt sent to {recipient}.'})

    @action(detail=True, methods=['post'], url_path='return-items', permission_classes=[IsGoodsReceiverOrAbove])
    @transaction.atomic
    def return_items(self, request, pk=None):
        sale = get_object_or_404(Sale.objects.prefetch_related('items__product'), pk=pk)
        if sale.status != Sale.Status.COMPLETED:
            return Response({'detail': 'Only completed sales can be returned.'}, status=status.HTTP_400_BAD_REQUEST)

        return_list = request.data.get('items', [])
        note = str(request.data.get('note', 'Customer return verified via QR')).strip()
        if not return_list:
            return Response({'detail': 'Select at least one item to return.'}, status=status.HTTP_400_BAD_REQUEST)

        sold_map = {item.product_id: item.quantity for item in sale.items.all()}
        processed = []

        for entry in return_list:
            product_id = int(entry.get('product', 0))
            qty = int(entry.get('quantity', 0))
            if qty < 1 or product_id not in sold_map:
                return Response({'detail': 'Invalid product or return quantity.'}, status=status.HTTP_400_BAD_REQUEST)
            if qty > sold_map[product_id]:
                return Response({'detail': 'Return quantity cannot exceed purchased quantity.'}, status=status.HTTP_400_BAD_REQUEST)

            product = Product.objects.select_for_update().get(pk=product_id)
            prev_qty = product.stock_quantity
            new_qty = prev_qty + qty
            product.stock_quantity = new_qty
            product.save(update_fields=['stock_quantity', 'updated_at'])
            StockMovement.objects.create(
                product=product,
                user=request.user,
                movement_type=StockMovement.MovementType.RETURNED,
                quantity=qty,
                previous_quantity=prev_qty,
                new_quantity=new_qty,
                reference=sale.receipt_number,
                note=note,
            )
            processed.append({'product': product.name, 'quantity': qty, 'new_stock': new_qty})

        record_audit(request.user, 'SALE_RETURN', f'sale:{sale.id}', {'items': processed}, request)
        return Response({'detail': 'Return processed and inventory updated.', 'returned': processed})


class VerifyReceiptView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, receipt_number):
        # Support either raw receipt_number or full verification URL/QR text
        cleaned = str(receipt_number).strip().split('/')[-1]
        sale = get_object_or_404(
            Sale.objects.select_related('user', 'customer').prefetch_related('items__product', 'mpesa_payments'),
            receipt_number=cleaned,
        )
        mpesa_payment = sale.mpesa_payments.filter(status__in=['success', 'completed']).first()
        return Response({
            'id': sale.id,
            'valid': sale.status == Sale.Status.COMPLETED,
            'receipt_number': sale.receipt_number,
            'etims_control_number': sale.etims_control_number,
            'status': sale.status,
            'payment_status_label': 'PAID IN FULL' if sale.status == Sale.Status.COMPLETED else 'BALANCE DUE',
            'payment_method': sale.payment_method,
            'payment_reference': mpesa_payment.mpesa_receipt_number if mpesa_payment else sale.payment_reference,
            'tax_amount': sale.tax_amount,
            'total': sale.total,
            'cashier': sale.user.username,
            'customer_name': sale.customer.name if sale.customer else 'Walk-in Customer',
            'created_at': sale.created_at,
            'items': [
                {
                    'product': item.product_id,
                    'product_name': item.product.name,
                    'sku': item.product.sku,
                    'quantity': item.quantity,
                    'unit_price': item.unit_price,
                    'line_total': item.line_total,
                }
                for item in sale.items.all()
            ],
        })
