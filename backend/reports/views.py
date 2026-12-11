import csv
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Sum
from django.db.models.functions import TruncDate, TruncMonth, TruncWeek
from django.http import HttpResponse
from django.shortcuts import render
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Expense, Shop, ShopDocument, StoreSettings
from accounts.permissions import IsAdminRole, IsOwnerOrManager, get_user_role, get_user_shop_id, is_admin_user
from inventory.models import Product, PurchaseOrder
from payments.models import MpesaPayment
from sales.models import Sale, SaleItem


def _scoped_sales(user, status_filter='completed', shop_id=None):
    qs = Sale.objects.all()
    if status_filter:
        qs = qs.filter(status=status_filter)
    role = get_user_role(user)
    if role == 'ADMIN':
        if shop_id:
            qs = qs.filter(shop_id=shop_id)
    elif role == 'MANAGER':
        mgr_shop = get_user_shop_id(user)
        qs = qs.filter(shop_id=mgr_shop) if mgr_shop else qs.filter(user=user)
    else:
        qs = qs.filter(user=user)
    return qs


class DashboardReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        today = timezone.localdate()
        shop_id = request.query_params.get('shop')
        sales = _scoped_sales(request.user, 'completed', shop_id=shop_id)
        today_sales = sales.filter(created_at__date=today)
        today_revenue = today_sales.aggregate(total=Sum('total'))['total'] or Decimal('0.00')
        total_revenue = sales.aggregate(total=Sum('total'))['total'] or Decimal('0.00')

        active_products = Product.objects.filter(is_active=True)
        total_products = active_products.count()
        inventory_agg = active_products.aggregate(
            cost_value=Sum(
                ExpressionWrapper(F('cost_price') * F('stock_quantity'), output_field=DecimalField(max_digits=14, decimal_places=2))
            ),
            retail_value=Sum(
                ExpressionWrapper(F('selling_price') * F('stock_quantity'), output_field=DecimalField(max_digits=14, decimal_places=2))
            ),
        )
        low_stock_qs = active_products.filter(stock_quantity__lte=F('reorder_level')).select_related('category')
        low_stock_products = [
            {
                'id': p.id,
                'name': p.name,
                'sku': p.sku,
                'category': p.category.name if p.category else '',
                'stock_quantity': p.stock_quantity,
                'reorder_level': p.reorder_level,
            }
            for p in low_stock_qs[:10]
        ]

        pending_payments_qs = MpesaPayment.objects.filter(status=MpesaPayment.Status.PENDING)
        if not is_admin_user(request.user):
            pending_payments_qs = pending_payments_qs.filter(sale__user=request.user)

        gross_profit = sum(
            (item.line_total - (item.product.cost_price * item.quantity))
            for sale in sales.prefetch_related('items__product')
            for item in sale.items.all()
        )

        expense_qs = Expense.objects.all()
        po_qs = PurchaseOrder.objects.filter(status__in=[PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.ORDERED])
        doc_qs = ShopDocument.objects.filter(expiry_date__isnull=False, expiry_date__lte=today + timedelta(days=30))
        if not is_admin_user(request.user):
            mgr_shop = get_user_shop_id(request.user)
            if mgr_shop:
                expense_qs = expense_qs.filter(shop_id=mgr_shop)
                po_qs = po_qs.filter(shop_id=mgr_shop)
                doc_qs = doc_qs.filter(shop_id=mgr_shop)
        elif shop_id:
            expense_qs = expense_qs.filter(shop_id=shop_id)
            po_qs = po_qs.filter(shop_id=shop_id)
            doc_qs = doc_qs.filter(shop_id=shop_id)

        total_expenses = expense_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        net_profit = Decimal(str(gross_profit)) - total_expenses

        shops_summary = []
        if is_admin_user(request.user):
            for sh in Shop.objects.filter(is_active=True).select_related('manager'):
                sh_sales = Sale.objects.filter(status='completed', shop=sh)
                sh_rev = sh_sales.aggregate(total=Sum('total'))['total'] or Decimal('0.00')
                sh_exp = Expense.objects.filter(shop=sh).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
                shops_summary.append({
                    'id': sh.id,
                    'name': sh.name,
                    'code': sh.code,
                    'location': sh.location,
                    'manager': sh.manager.username if sh.manager else 'Unassigned',
                    'sales_count': sh_sales.count(),
                    'revenue': sh_rev,
                    'expenses': sh_exp,
                    'net': sh_rev - sh_exp,
                })

        return Response({
            'total_products': total_products,
            'inventory_value': inventory_agg['cost_value'] or Decimal('0.00'),
            'retail_inventory_value': inventory_agg['retail_value'] or Decimal('0.00'),
            'today_sales': today_revenue,
            'today_revenue': today_revenue,
            'today_transactions': today_sales.count(),
            'total_revenue': total_revenue,
            'total_transactions': sales.count(),
            'transaction_count': today_sales.count(),
            'gross_profit': gross_profit,
            'total_expenses': total_expenses,
            'net_profit': net_profit,
            'incoming_orders_count': po_qs.count(),
            'expiring_documents_count': doc_qs.count(),
            'shops_summary': shops_summary,
            'low_stock_count': low_stock_qs.count(),
            'low_stock_products': low_stock_products,
            'pending_payments': pending_payments_qs.count(),
        })


class SalesChartView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed')
        today = timezone.localdate()

        # Daily sales (last 14 days)
        start_daily = today - timedelta(days=13)
        daily_rows = (
            sales.filter(created_at__date__gte=start_daily)
            .annotate(day=TruncDate('created_at'))
            .values('day')
            .annotate(revenue=Sum('total'), count=Count('id'))
            .order_by('day')
        )
        daily_map = {row['day']: row for row in daily_rows}
        daily_sales = []
        for i in range(14):
            d = start_daily + timedelta(days=i)
            row = daily_map.get(d, {})
            daily_sales.append({
                'date': d.isoformat(),
                'revenue': float(row.get('revenue') or 0),
                'count': int(row.get('count') or 0),
            })

        # Weekly revenue (last 8 weeks)
        start_weekly = today - timedelta(weeks=8)
        weekly_rows = (
            sales.filter(created_at__date__gte=start_weekly)
            .annotate(week=TruncWeek('created_at'))
            .values('week')
            .annotate(revenue=Sum('total'), count=Count('id'))
            .order_by('week')
        )
        weekly_revenue = [
            {
                'week': row['week'].date().isoformat() if row['week'] else '',
                'revenue': float(row['revenue'] or 0),
                'count': int(row['count'] or 0),
            }
            for row in weekly_rows
        ]

        # Monthly revenue (last 6 months)
        start_monthly = today - timedelta(days=180)
        monthly_rows = (
            sales.filter(created_at__date__gte=start_monthly)
            .annotate(month=TruncMonth('created_at'))
            .values('month')
            .annotate(revenue=Sum('total'), count=Count('id'))
            .order_by('month')
        )
        monthly_revenue = [
            {
                'month': row['month'].strftime('%Y-%m') if row['month'] else '',
                'revenue': float(row['revenue'] or 0),
                'count': int(row['count'] or 0),
            }
            for row in monthly_rows
        ]

        # Best-selling products
        item_qs = SaleItem.objects.filter(sale__in=sales)
        best_selling = [
            {
                'product_id': row['product_id'],
                'name': row['product__name'],
                'quantity': int(row['total_qty'] or 0),
                'revenue': float(row['total_rev'] or 0),
            }
            for row in item_qs.values('product_id', 'product__name')
            .annotate(total_qty=Sum('quantity'), total_rev=Sum('line_total'))
            .order_by('-total_qty')[:5]
        ]

        # Payment method distribution
        payment_methods = [
            {
                'method': row['payment_method'],
                'count': int(row['count'] or 0),
                'total': float(row['total'] or 0),
            }
            for row in sales.values('payment_method').annotate(count=Count('id'), total=Sum('total'))
        ]

        return Response({
            'daily_sales': daily_sales,
            'weekly_revenue': weekly_revenue,
            'monthly_revenue': monthly_revenue,
            'best_selling_products': best_selling,
            'payment_methods': payment_methods,
        })


class SalesReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed').select_related('user', 'customer')
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        if date_from:
            sales = sales.filter(created_at__date__gte=date_from)
        if date_to:
            sales = sales.filter(created_at__date__lte=date_to)

        agg = sales.aggregate(total_revenue=Sum('total'), total_count=Count('id'))
        by_method = list(
            sales.values('payment_method').annotate(count=Count('id'), total=Sum('total'))
        )
        rows = [
            {
                'id': s.id,
                'receipt_number': s.receipt_number,
                'cashier': s.user.username,
                'customer': s.customer.name if s.customer else 'Walk-in',
                'payment_method': s.payment_method,
                'total': s.total,
                'created_at': s.created_at,
            }
            for s in sales[:100]
        ]
        return Response({
            'total_revenue': agg['total_revenue'] or Decimal('0.00'),
            'transaction_count': agg['total_count'] or 0,
            'by_payment_method': by_method,
            'sales': rows,
        })


class InventoryReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        products = Product.objects.filter(is_active=True).select_related('category')
        low_stock = products.filter(stock_quantity__lte=F('reorder_level'))
        out_of_stock = products.filter(stock_quantity=0)
        agg = products.aggregate(
            cost_value=Sum(
                ExpressionWrapper(F('cost_price') * F('stock_quantity'), output_field=DecimalField(max_digits=14, decimal_places=2))
            ),
            retail_value=Sum(
                ExpressionWrapper(F('selling_price') * F('stock_quantity'), output_field=DecimalField(max_digits=14, decimal_places=2))
            ),
        )
        return Response({
            'product_count': products.count(),
            'low_stock_count': low_stock.count(),
            'out_of_stock_count': out_of_stock.count(),
            'cost_value': agg['cost_value'] or Decimal('0.00'),
            'retail_value': agg['retail_value'] or Decimal('0.00'),
            'low_stock_items': [
                {
                    'id': p.id,
                    'name': p.name,
                    'sku': p.sku,
                    'category': p.category.name if p.category else '',
                    'stock_quantity': p.stock_quantity,
                    'reorder_level': p.reorder_level,
                    'selling_price': p.selling_price,
                }
                for p in low_stock
            ],
        })


class SummaryReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed')
        return Response({
            'total_sales': sales.aggregate(total=Sum('total'))['total'] or 0,
            'transaction_count': sales.count(),
            'product_count': Product.objects.filter(is_active=True).count(),
            'low_stock_count': Product.objects.filter(is_active=True, stock_quantity__lte=F('reorder_level')).count(),
        })


class ExportSalesCsvView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed').select_related('user', 'customer')
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        if date_from:
            sales = sales.filter(created_at__date__gte=date_from)
        if date_to:
            sales = sales.filter(created_at__date__lte=date_to)

        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="smartstock_sales_report.csv"'
        writer = csv.writer(response)
        writer.writerow(['Receipt Number', 'Date', 'Cashier', 'Customer', 'Payment Method', 'Status', 'Total (KES)'])
        for sale in sales:
            writer.writerow([
                sale.receipt_number,
                timezone.localtime(sale.created_at).strftime('%Y-%m-%d %H:%M:%S'),
                sale.user.username,
                sale.customer.name if sale.customer else 'Walk-in',
                sale.payment_method,
                sale.status,
                f'{sale.total:.2f}',
            ])
        return response


class PrintableReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed').select_related('user', 'customer')[:50]
        total_revenue = _scoped_sales(request.user, 'completed').aggregate(total=Sum('total'))['total'] or Decimal('0.00')
        low_stock_products = Product.objects.filter(is_active=True, stock_quantity__lte=F('reorder_level'))
        return render(
            request,
            'reports/sales_report.html',
            {
                'store': StoreSettings.get_solo(),
                'sales': sales,
                'total_revenue': total_revenue,
                'low_stock_products': low_stock_products,
                'generated_at': timezone.now(),
            },
        )


class BusinessIntelligenceView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        sales = _scoped_sales(request.user, 'completed').prefetch_related('items__product')
        total_revenue = sum((s.total for s in sales), Decimal('0.00'))
        total_cogs = sum(
            (item.product.cost_price * item.quantity for s in sales for item in s.items.all()),
            Decimal('0.00'),
        )
        gross_profit = total_revenue - total_cogs
        margin_pct = round(float(gross_profit / total_revenue * 100), 2) if total_revenue > 0 else 0.0

        since_30 = timezone.now() - timedelta(days=30)
        recent_sales = _scoped_sales(request.user, 'completed').filter(created_at__gte=since_30)
        sold_map = {
            row['product_id']: int(row['qty'] or 0)
            for row in SaleItem.objects.filter(sale__in=recent_sales)
            .values('product_id')
            .annotate(qty=Sum('quantity'))
        }

        active_products = Product.objects.filter(is_active=True).select_related('category', 'supplier')
        slow_moving = []
        replenishment = []

        for p in active_products:
            sold_30 = sold_map.get(p.id, 0)
            avg_daily = sold_30 / 30.0
            days_left = round(p.stock_quantity / avg_daily, 1) if avg_daily > 0 else None

            if sold_30 <= 2:
                slow_moving.append({
                    'id': p.id,
                    'name': p.name,
                    'sku': p.sku,
                    'stock_quantity': p.stock_quantity,
                    'sold_30_days': sold_30,
                })

            if p.stock_quantity <= p.reorder_level or (days_left is not None and days_left <= 14):
                suggested_order = max(p.reorder_level * 2 - p.stock_quantity, int(round(avg_daily * 14)) - p.stock_quantity, 5)
                replenishment.append({
                    'id': p.id,
                    'name': p.name,
                    'sku': p.sku,
                    'supplier': p.supplier.name if p.supplier else 'Unassigned',
                    'current_stock': p.stock_quantity,
                    'reorder_level': p.reorder_level,
                    'sold_30_days': sold_30,
                    'days_of_stock_left': days_left,
                    'recommended_order_qty': max(1, suggested_order),
                })

        return Response({
            'revenue': total_revenue,
            'cogs': total_cogs,
            'gross_profit': gross_profit,
            'gross_margin_pct': margin_pct,
            'slow_moving_products': slow_moving[:10],
            'replenishment_recommendations': replenishment[:15],
        })


class CashierPerformanceView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        from django.contrib.auth import get_user_model
        from django.db.models import Q
        from accounts.permissions import get_user_role

        User = get_user_model()
        today = timezone.localdate()
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        shop_id = request.query_params.get('shop')

        sales_qs = Sale.objects.filter(status=Sale.Status.COMPLETED)
        if date_from:
            sales_qs = sales_qs.filter(created_at__date__gte=date_from)
        if date_to:
            sales_qs = sales_qs.filter(created_at__date__lte=date_to)

        workers = User.objects.select_related('profile', 'profile__shop').filter(is_active=True).order_by('username')
        if not is_admin_user(request.user):
            mgr_shop = get_user_shop_id(request.user)
            workers = workers.filter(profile__shop_id=mgr_shop) if mgr_shop else workers.filter(id=request.user.id)
        elif shop_id:
            workers = workers.filter(profile__shop_id=shop_id)
        data = []
        for worker in workers:
            w_sales = sales_qs.filter(user=worker)
            agg = w_sales.aggregate(
                sales_count=Count('id'),
                total_revenue=Sum('total'),
                cash_total=Sum('total', filter=Q(payment_method='cash')),
                mpesa_total=Sum('total', filter=Q(payment_method='mpesa')),
                card_total=Sum('total', filter=Q(payment_method='card')),
                bank_total=Sum('total', filter=Q(payment_method='bank_transfer')),
                today_count=Count('id', filter=Q(created_at__date=today)),
                today_rev=Sum('total', filter=Q(created_at__date=today)),
            )
            count = agg['sales_count'] or 0
            rev = agg['total_revenue'] or Decimal('0.00')
            full_name = f'{worker.first_name} {worker.last_name}'.strip() or worker.username
            data.append({
                'user_id': worker.id,
                'username': worker.username,
                'full_name': full_name,
                'role': get_user_role(worker),
                'sales_count': count,
                'total_revenue': rev,
                'average_sale': round(rev / count, 2) if count else Decimal('0.00'),
                'cash_total': agg['cash_total'] or Decimal('0.00'),
                'mpesa_total': agg['mpesa_total'] or Decimal('0.00'),
                'card_total': agg['card_total'] or Decimal('0.00'),
                'bank_total': agg['bank_total'] or Decimal('0.00'),
                'today_sales_count': agg['today_count'] or 0,
                'today_revenue': agg['today_rev'] or Decimal('0.00'),
            })
        data.sort(key=lambda item: float(item['total_revenue']), reverse=True)
        return Response(data)
