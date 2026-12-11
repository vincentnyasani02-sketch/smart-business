from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from inventory.models import Category, Product
from sales.models import Sale

User = get_user_model()


class SalesWorkflowTests(APITestCase):
    def setUp(self):
        self.cashier = User.objects.create_user(username='pos_cashier', password='Password@123')
        self.cat = Category.objects.create(name='Snacks')
        self.product = Product.objects.create(
            category=self.cat,
            name='Biscuits',
            sku='SNK-01',
            cost_price=Decimal('20.00'),
            selling_price=Decimal('35.00'),
            stock_quantity=10,
            reorder_level=2,
        )
        self.client.force_authenticate(user=self.cashier)

    def test_cash_sale_completes_and_deducts_stock(self):
        res = self.client.post(
            '/api/sales/',
            {'payment_method': 'cash', 'items': [{'product': self.product.id, 'quantity': 4}]},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['status'], Sale.Status.COMPLETED)
        self.assertTrue(res.data['stock_deducted'])
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 6)

    def test_mpesa_sale_stays_pending_and_does_not_deduct_stock(self):
        res = self.client.post(
            '/api/sales/',
            {'payment_method': 'mpesa', 'items': [{'product': self.product.id, 'quantity': 4}]},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['status'], Sale.Status.PENDING)
        self.assertFalse(res.data['stock_deducted'])
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 10)

    def test_insufficient_stock_is_rejected(self):
        res = self.client.post(
            '/api/sales/',
            {'payment_method': 'cash', 'items': [{'product': self.product.id, 'quantity': 99}]},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 10)

    def test_offline_client_reference_prevents_duplicate_and_verify_receipt(self):
        payload = {
            'payment_method': 'cash',
            'client_reference': 'offline-uuid-001',
            'items': [{'product': self.product.id, 'quantity': 2}],
        }
        r1 = self.client.post('/api/sales/', payload, format='json')
        r2 = self.client.post('/api/sales/', payload, format='json')
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r1.data['id'], r2.data['id'])
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 8)

        verify = self.client.get(f"/api/sales/verify/{r1.data['receipt_number']}/")
        self.assertEqual(verify.status_code, status.HTTP_200_OK)
        self.assertTrue(verify.data['valid'])
        self.assertEqual(len(verify.data['items']), 1)

        self.cashier.profile.role = 'GOODS_RECEIVER'
        self.cashier.profile.save(update_fields=['role'])
        ret = self.client.post(
            f"/api/sales/{r1.data['id']}/return-items/",
            {'items': [{'product': self.product.id, 'quantity': 1}], 'note': 'QR verified return'},
            format='json',
        )
        self.assertEqual(ret.status_code, status.HTTP_200_OK)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 9)
