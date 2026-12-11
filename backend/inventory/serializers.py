from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from .models import Category, Product, PurchaseOrder, PurchaseOrderItem, StockMovement, Supplier


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = ['id', 'name', 'phone', 'email', 'address']


class CategorySerializer(serializers.ModelSerializer):
    product_count = serializers.IntegerField(source='products.count', read_only=True)

    class Meta:
        model = Category
        fields = ['id', 'name', 'description', 'product_count']


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    username = serializers.CharField(source='user.username', read_only=True, default='system')

    class Meta:
        model = StockMovement
        fields = [
            'id',
            'product',
            'product_name',
            'user',
            'username',
            'movement_type',
            'quantity',
            'previous_quantity',
            'new_quantity',
            'reference',
            'note',
            'created_at',
        ]
        read_only_fields = ['user', 'previous_quantity', 'new_quantity', 'created_at']


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)

    class Meta:
        model = PurchaseOrderItem
        fields = ['id', 'product', 'product_name', 'quantity', 'unit_cost', 'line_total']
        read_only_fields = ['line_total']


class PurchaseOrderSerializer(serializers.ModelSerializer):
    items = PurchaseOrderItemSerializer(many=True)
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')

    class Meta:
        model = PurchaseOrder
        fields = [
            'id',
            'po_number',
            'supplier',
            'supplier_name',
            'shop',
            'shop_name',
            'created_by',
            'created_by_name',
            'status',
            'total_cost',
            'notes',
            'created_at',
            'received_at',
            'items',
        ]
        read_only_fields = ['po_number', 'created_by', 'total_cost', 'created_at', 'received_at']

    @transaction.atomic
    def create(self, validated_data):
        items_data = validated_data.pop('items', [])
        if not items_data:
            raise serializers.ValidationError({'items': 'At least one item is required.'})
        po = PurchaseOrder.objects.create(created_by=self.context['request'].user, **validated_data)
        total = Decimal('0.00')
        for item in items_data:
            qty = item['quantity']
            unit_cost = item['unit_cost']
            if qty < 1 or unit_cost < 0:
                raise serializers.ValidationError({'items': 'Invalid quantity or unit cost.'})
            line_total = unit_cost * qty
            total += line_total
            PurchaseOrderItem.objects.create(
                purchase_order=po,
                product=item['product'],
                quantity=qty,
                unit_cost=unit_cost,
                line_total=line_total,
            )
        po.total_cost = total
        po.save(update_fields=['total_cost'])
        return po


class ProductSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    category_name = serializers.CharField(source='category.name', read_only=True)
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')
    is_low_stock = serializers.BooleanField(read_only=True)

    class Meta:
        model = Product
        fields = [
            'id',
            'category',
            'category_name',
            'supplier',
            'shop',
            'shop_name',
            'name',
            'sku',
            'barcode',
            'description',
            'cost_price',
            'selling_price',
            'stock_quantity',
            'reorder_level',
            'is_active',
            'is_low_stock',
            'status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def validate_cost_price(self, value):
        if value < 0:
            raise serializers.ValidationError('Cost price cannot be negative.')
        return value

    def validate_selling_price(self, value):
        if value < 0:
            raise serializers.ValidationError('Selling price cannot be negative.')
        return value

    def validate_stock_quantity(self, value):
        if value < 0:
            raise serializers.ValidationError('Stock quantity cannot be negative.')
        return value

    def get_status(self, obj):
        if obj.stock_quantity == 0:
            return 'out_of_stock'
        if obj.is_low_stock:
            return 'low_stock'
        return 'in_stock'
