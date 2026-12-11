from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from inventory.models import Category, Product
from sales.models import Sale, SaleItem
from sales.services import finalize_sale_and_deduct_stock

User = get_user_model()


class ReportsTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='rep_user', password='Password@123')
        cat = Category.objects.create(name='Food')
        prod = Product.objects.create(
            category=cat,
            name='Bread',
            sku='BRD-01',
            cost_price=Decimal('45.00'),
            selling_price=Decimal('65.00'),
            stock_quantity=20,
            reorder_level=5,
        )
        sale = Sale.objects.create(
            user=self.user,
            payment_method=Sale.PaymentMethod.CASH,
            status=Sale.Status.PENDING,
            subtotal=Decimal('130.00'),
            total=Decimal('130.00'),
        )
        SaleItem.objects.create(sale=sale, product=prod, quantity=2, unit_price=Decimal('65.00'), line_total=Decimal('130.00'))
        finalize_sale_and_deduct_stock(sale.id)
        self.client.force_authenticate(user=self.user)

    def test_dashboard_and_charts_and_csv(self):
        dash = self.client.get('/api/reports/dashboard/')
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        self.assertEqual(float(dash.data['today_revenue']), 130.0)
        self.assertEqual(dash.data['total_products'], 1)

        chart = self.client.get('/api/reports/sales-chart/')
        self.assertEqual(chart.status_code, status.HTTP_200_OK)
        self.assertEqual(len(chart.data['best_selling_products']), 1)

        csv_res = self.client.get('/api/reports/export/csv/')
        self.assertEqual(csv_res.status_code, status.HTTP_200_OK)
        self.assertIn('text/csv', csv_res['Content-Type'])

        home_res = self.client.get('/')
        self.assertEqual(home_res.status_code, status.HTTP_200_OK)
        self.assertContains(home_res, 'SmartStock POS')

        print_res = self.client.get('/api/reports/print/')
        self.assertEqual(print_res.status_code, status.HTTP_200_OK)
        self.assertContains(print_res, 'Sales &amp; Inventory Report')

        bi_res = self.client.get('/api/reports/business-intelligence/')
        self.assertEqual(bi_res.status_code, status.HTTP_200_OK)
        self.assertEqual(float(bi_res.data['cogs']), 90.0)
        self.assertEqual(float(bi_res.data['gross_profit']), 40.0)

        perf_forbidden = self.client.get('/api/reports/cashier-performance/')
        self.assertEqual(perf_forbidden.status_code, status.HTTP_403_FORBIDDEN)

        admin = User.objects.create_user(username='rep_admin', password='Password@123', is_staff=True)
        self.client.force_authenticate(user=admin)
        perf_res = self.client.get('/api/reports/cashier-performance/')
        self.assertEqual(perf_res.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(perf_res.data), 1)
