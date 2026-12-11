import requests
from django.db import transaction
from django.utils import timezone
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Notification
from accounts.notifications import create_notification
from accounts.permissions import IsAdminRole, get_user_role, get_user_shop_id, is_admin_user, record_audit
from sales.models import Sale
from sales.services import finalize_sale_and_deduct_stock
from .daraja import DarajaClient, DarajaError, map_result_code_to_status, normalize_kenyan_phone
from .models import MpesaPayment
from .serializers import MpesaPaymentSerializer


class MpesaPaymentViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = MpesaPayment.objects.select_related('sale', 'sale__user').all()
    serializer_class = MpesaPaymentSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [filters.SearchFilter]
    search_fields = ['transaction_reference', 'mpesa_receipt_number', 'phone_number', 'sale__receipt_number']

    def get_queryset(self):
        qs = super().get_queryset()
        role = get_user_role(self.request.user)
        if role == 'ADMIN':
            if not self.request.user.is_superuser:
                from django.db.models import Q
                qs = qs.filter(Q(sale__shop__owner=self.request.user) | Q(sale__shop__isnull=True))
        elif role == 'MANAGER':
            shop_id = get_user_shop_id(self.request.user)
            qs = qs.filter(sale__shop_id=shop_id) if shop_id else qs.filter(sale__user=self.request.user)
        else:
            qs = qs.filter(sale__user=self.request.user)

        params = self.request.query_params
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        if params.get('date_from'):
            qs = qs.filter(created_at__date__gte=params['date_from'])
        if params.get('date_to'):
            qs = qs.filter(created_at__date__lte=params['date_to'])
        return qs

    @action(detail=False, methods=['post'], url_path='stk-push')
    def stk_push(self, request):
        sale_id = request.data.get('sale')
        raw_phone = str(request.data.get('phone_number', '')).strip()

        if not sale_id or not raw_phone:
            return Response(
                {'detail': 'Sale and phone number are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            normalized_phone = normalize_kenyan_phone(raw_phone)
        except DarajaError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            sale_qs = Sale.objects.all() if is_admin_user(request.user) else Sale.objects.filter(user=request.user)
            sale = sale_qs.get(id=sale_id)
        except Sale.DoesNotExist:
            return Response({'detail': 'Sale not found.'}, status=status.HTTP_404_NOT_FOUND)

        if sale.status == Sale.Status.COMPLETED or sale.stock_deducted:
            return Response({'detail': 'This sale has already been paid.'}, status=status.HTTP_400_BAD_REQUEST)

        client = DarajaClient()
        if not client.is_configured():
            return Response(
                {'detail': 'M-Pesa Daraja credentials are not configured on the server.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        payment = MpesaPayment.objects.create(
            sale=sale,
            phone_number=normalized_phone,
            amount=sale.total,
            status=MpesaPayment.Status.PENDING,
        )

        try:
            daraja = client.stk_push(
                phone_number=normalized_phone,
                amount=sale.total,
                account_reference=sale.receipt_number,
                transaction_desc='SmartStock POS',
            )
            payment.checkout_request_id = daraja.get('CheckoutRequestID', '')
            payment.merchant_request_id = daraja.get('MerchantRequestID', '')
            payment.result_code = str(daraja.get('ResponseCode', ''))
            payment.result_description = daraja.get('ResponseDescription', 'STK Push sent')
            payment.save(
                update_fields=[
                    'checkout_request_id',
                    'merchant_request_id',
                    'result_code',
                    'result_description',
                    'updated_at',
                ]
            )
            record_audit(
                request.user,
                'MPESA_STK_PUSH',
                f'payment:{payment.id}',
                {'sale': sale.receipt_number, 'checkout_request_id': payment.checkout_request_id},
                request,
            )
            return Response(MpesaPaymentSerializer(payment).data, status=status.HTTP_201_CREATED)
        except (requests.RequestException, DarajaError) as exc:
            detail_msg = str(exc)
            if isinstance(exc, requests.HTTPError) and exc.response is not None:
                detail_msg = exc.response.text or detail_msg
            payment.status = MpesaPayment.Status.FAILED
            payment.result_description = detail_msg
            payment.save(update_fields=['status', 'result_description', 'updated_at'])
            return Response(
                {'detail': 'M-Pesa STK Push request failed.', 'error': detail_msg},
                status=status.HTTP_502_BAD_GATEWAY,
            )

    @action(detail=True, methods=['post'], url_path='query-status')
    def query_status(self, request, pk=None):
        payment = self.get_object()
        if payment.status != MpesaPayment.Status.PENDING:
            return Response(MpesaPaymentSerializer(payment).data)

        if not payment.checkout_request_id:
            return Response(
                {'detail': 'Missing CheckoutRequestID for this transaction.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        client = DarajaClient()
        if not client.is_configured():
            return Response(
                {'detail': 'M-Pesa Daraja credentials are not configured.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            daraja = client.stk_query(payment.checkout_request_id)
        except requests.RequestException as exc:
            return Response(
                {'detail': 'Unable to query Daraja transaction status.', 'error': str(exc)},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        result_code = daraja.get('ResultCode')
        if result_code is None:
            return Response(MpesaPaymentSerializer(payment).data)

        mapped_status = map_result_code_to_status(result_code)
        with transaction.atomic():
            locked = MpesaPayment.objects.select_for_update().get(pk=payment.pk)
            if locked.status == MpesaPayment.Status.PENDING:
                locked.result_code = str(result_code)
                locked.result_description = daraja.get('ResultDesc', '')
                locked.status = mapped_status
                locked.save(update_fields=['status', 'result_code', 'result_description', 'updated_at'])
                if mapped_status == MpesaPayment.Status.SUCCESS:
                    finalize_sale_and_deduct_stock(locked.sale_id)
            payment = locked

        return Response(MpesaPaymentSerializer(payment).data)

    @action(detail=False, methods=['post'], url_path='reconcile', permission_classes=[IsAdminRole])
    @transaction.atomic
    def reconcile(self, request):
        """
        Automatically reconcile M-Pesa SUCCESS payments whose amount matches sale.total
        and sale is completed; return summary of matched vs unmatched transactions.
        """
        now = timezone.now()
        candidates = MpesaPayment.objects.select_for_update().select_related('sale').filter(
            status=MpesaPayment.Status.SUCCESS,
            reconciled=False,
        )
        reconciled_count = 0
        discrepancies = []

        for p in candidates:
            if p.sale.status == Sale.Status.COMPLETED and p.amount == p.sale.total and p.mpesa_receipt_number:
                p.reconciled = True
                p.reconciled_at = now
                p.reconciled_by = request.user
                p.save(update_fields=['reconciled', 'reconciled_at', 'reconciled_by', 'updated_at'])
                reconciled_count += 1
            else:
                discrepancies.append({
                    'id': p.id,
                    'transaction_reference': p.transaction_reference,
                    'sale_receipt': p.sale.receipt_number,
                    'payment_amount': p.amount,
                    'sale_total': p.sale.total,
                    'sale_status': p.sale.status,
                })

        unmatched = MpesaPayment.objects.filter(reconciled=False).exclude(status=MpesaPayment.Status.SUCCESS).count()
        record_audit(
            request.user,
            'MPESA_RECONCILE',
            'payments',
            {'reconciled_count': reconciled_count, 'discrepancies': len(discrepancies)},
            request,
        )
        return Response({
            'reconciled_count': reconciled_count,
            'discrepancies': discrepancies,
            'unmatched_non_success_count': unmatched,
        })


class MpesaCallbackView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        body = request.data.get('Body') if isinstance(request.data, dict) else None
        callback = body.get('stkCallback') if isinstance(body, dict) else None
        if not isinstance(callback, dict) or not callback.get('CheckoutRequestID'):
            return Response(
                {'ResultCode': 1, 'ResultDesc': 'Invalid callback payload'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        checkout_request_id = callback.get('CheckoutRequestID', '')
        try:
            payment = MpesaPayment.objects.select_for_update().select_related('sale').get(
                checkout_request_id=checkout_request_id
            )
        except MpesaPayment.DoesNotExist:
            return Response({'ResultCode': 1, 'ResultDesc': 'Payment record not found'})

        # Duplicate callback protection: ignore if already finalized
        if payment.status != MpesaPayment.Status.PENDING:
            return Response({'ResultCode': 0, 'ResultDesc': 'Already processed'})

        result_code = callback.get('ResultCode')
        payment.callback_payload = request.data
        payment.result_code = str(result_code if result_code is not None else '')
        payment.result_description = str(callback.get('ResultDesc', ''))

        if str(result_code) == '0':
            metadata_items = callback.get('CallbackMetadata', {}).get('Item', [])
            for item in metadata_items:
                name = item.get('Name')
                if name == 'MpesaReceiptNumber':
                    payment.mpesa_receipt_number = str(item.get('Value', ''))
                elif name == 'TransactionDate':
                    payment.transaction_date = str(item.get('Value', ''))

            payment.status = MpesaPayment.Status.SUCCESS
            payment.updated_at = timezone.now()
            payment.save(
                update_fields=[
                    'callback_payload',
                    'status',
                    'result_code',
                    'result_description',
                    'mpesa_receipt_number',
                    'transaction_date',
                    'updated_at',
                ]
            )
            finalize_sale_and_deduct_stock(payment.sale_id)
            record_audit(
                None,
                'MPESA_CALLBACK_SUCCESS',
                f'payment:{payment.id}',
                {'receipt': payment.mpesa_receipt_number, 'sale': payment.sale.receipt_number},
                request,
            )
        else:
            payment.status = map_result_code_to_status(result_code)
            payment.updated_at = timezone.now()
            payment.save(
                update_fields=[
                    'callback_payload',
                    'status',
                    'result_code',
                    'result_description',
                    'updated_at',
                ]
            )
            record_audit(
                None,
                f'MPESA_CALLBACK_{payment.status.upper()}',
                f'payment:{payment.id}',
                {'result_code': payment.result_code, 'desc': payment.result_description},
                request,
            )
            create_notification(
                category=Notification.Category.PAYMENT_ALERT,
                title=f'M-Pesa Payment {payment.status.title()}',
                message=f'Sale {payment.sale.receipt_number} ({payment.phone_number}, KES {payment.amount}) {payment.status}: {payment.result_description}',
            )

        return Response({'ResultCode': 0, 'ResultDesc': 'Accepted'})
