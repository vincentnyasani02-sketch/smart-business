import hashlib
import secrets

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.forms import SetPasswordForm
from django.core.mail import send_mail
from django.conf import settings
from django.utils import timezone
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.encoding import force_bytes

from django.db.models import Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import AuditLog, EmailOtpChallenge, Expense, Notification, Shop, ShopDocument, StoreSettings, UserProfile
from .notifications import create_notification, send_whatsapp_message
from .permissions import (
    IsAdminOrReadOnly,
    IsAdminRole,
    IsGoodsReceiverOrAbove,
    IsOwnerOrManager,
    get_user_role,
    get_user_shop_id,
    is_admin_user,
    record_audit,
)
from .serializers import (
    AuditLogSerializer,
    ChangePasswordSerializer,
    ExpenseSerializer,
    NotificationSerializer,
    PasswordResetRequestSerializer,
    RegisterSerializer,
    ShopDocumentSerializer,
    ShopSerializer,
    StoreSettingsSerializer,
    UserManageSerializer,
    UserSerializer,
)

User = get_user_model()


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        username = request.data.get('username', '').strip()
        password = request.data.get('password', '')
        candidate = User.objects.select_related('profile').filter(username=username).first()
        if candidate and candidate.check_password(password) and not candidate.is_active:
            status_val = getattr(candidate.profile, 'approval_status', UserProfile.ApprovalStatus.PENDING)
            if status_val == UserProfile.ApprovalStatus.REJECTED:
                return Response({'detail': 'Your account registration was rejected by the administrator.'}, status=status.HTTP_403_FORBIDDEN)
            return Response({'detail': 'Your account is pending administrator verification. You will receive an email once approved.'}, status=status.HTTP_403_FORBIDDEN)

        user = authenticate(request=request, username=username, password=password)
        if not user:
            return Response({'detail': 'Invalid username or password.'}, status=status.HTTP_401_UNAUTHORIZED)

        profile = getattr(user, 'profile', None)
        if profile and profile.two_factor_enabled:
            if not user.email:
                return Response({'detail': 'Two-factor authentication requires an email address.'}, status=status.HTTP_400_BAD_REQUEST)

            code = f'{secrets.randbelow(900000) + 100000}'
            challenge = EmailOtpChallenge.objects.create(
                user=user,
                code_hash=hashlib.sha256(code.encode()).hexdigest(),
                expires_at=timezone.now() + timezone.timedelta(minutes=10),
            )
            EmailOtpChallenge.objects.filter(user=user, consumed=False).exclude(id=challenge.id).update(consumed=True)

            send_mail(
                subject='Your SmartStock POS login code',
                message=f'Your SmartStock POS verification code is {code}. It expires in 10 minutes.',
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )

            email_name, email_domain = user.email.rsplit('@', 1)
            masked_email = f'{email_name[:2]}***@{email_domain}'
            record_audit(user, 'LOGIN_2FA_SENT', f'user:{user.id}', request=request)
            return Response({'requires_2fa': True, 'challenge_id': challenge.id, 'masked_email': masked_email})

        refresh = RefreshToken.for_user(user)
        record_audit(user, 'USER_LOGIN', f'user:{user.id}', request=request)
        return Response({'access': str(refresh.access_token), 'refresh': str(refresh)})


class VerifyLoginOtpView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        challenge_id = request.data.get('challenge_id')
        code = str(request.data.get('code', '')).strip()
        if not challenge_id or len(code) != 6 or not code.isdigit():
            return Response({'detail': 'Enter the 6-digit verification code.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            challenge = EmailOtpChallenge.objects.select_related('user').get(id=challenge_id)
        except EmailOtpChallenge.DoesNotExist:
            return Response({'detail': 'Verification code is invalid or expired.'}, status=status.HTTP_400_BAD_REQUEST)

        if challenge.consumed:
            return Response({'detail': 'Verification code is invalid or expired.'}, status=status.HTTP_400_BAD_REQUEST)
        if challenge.expires_at < timezone.now():
            challenge.consumed = True
            challenge.save(update_fields=['consumed'])
            return Response({'detail': 'Verification code has expired.'}, status=status.HTTP_400_BAD_REQUEST)
        if challenge.attempts >= 5:
            challenge.consumed = True
            challenge.save(update_fields=['consumed'])
            return Response({'detail': 'Too many incorrect attempts.'}, status=status.HTTP_400_BAD_REQUEST)

        code_hash = hashlib.sha256(code.encode()).hexdigest()
        if secrets.compare_digest(code_hash, challenge.code_hash):
            challenge.consumed = True
            challenge.save(update_fields=['consumed'])
            refresh = RefreshToken.for_user(challenge.user)
            record_audit(challenge.user, 'USER_LOGIN_2FA', f'user:{challenge.user.id}', request=request)
            return Response({'access': str(refresh.access_token), 'refresh': str(refresh)})

        challenge.attempts += 1
        challenge.save(update_fields=['attempts'])
        return Response({'detail': 'Verification code is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        record_audit(user, 'USER_REGISTER', f'user:{user.id}', request=request)

        if user.email:
            send_mail(
                subject='SmartStock POS — Account Awaiting Verification',
                message=(
                    f'Hello {user.first_name or user.username},\n\n'
                    'Your SmartStock POS account has been created and is awaiting administrator verification. '
                    'You will receive an email once an administrator approves your account.\n'
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=True,
            )

        admin_emails = list(
            User.objects.filter(is_active=True, profile__role=UserProfile.Role.ADMIN)
            .exclude(email='')
            .values_list('email', flat=True)
        )
        create_notification(
            category=Notification.Category.SYSTEM,
            title=f'New Account Verification Request: {user.username}',
            message=f'{user.username} ({user.email}) requested role {user.profile.role}. Review in Users.',
        )
        if admin_emails:
            send_mail(
                subject=f'[SmartStock POS] New User Verification Request: {user.username}',
                message=f'User {user.username} ({user.email}) has registered and is awaiting your verification in Users.',
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=admin_emails,
                fail_silently=True,
            )

        data = UserSerializer(user).data
        data['detail'] = 'Account created. Check your email and wait for administrator verification.'
        return Response(data, status=status.HTTP_201_CREATED)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        refresh_token = request.data.get('refresh')
        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                token.blacklist()
            except TokenError:
                pass
        record_audit(request.user, 'USER_LOGOUT', f'user:{request.user.id}', request=request)
        return Response({'detail': 'Logged out successfully.'}, status=status.HTTP_200_OK)


class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.select_related('profile', 'profile__shop').order_by('id')
    serializer_class = UserManageSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [IsOwnerOrManager()]
        return [IsAdminRole()]

    def get_queryset(self):
        qs = super().get_queryset()
        if is_admin_user(self.request.user):
            return qs
        shop_id = get_user_shop_id(self.request.user)
        if shop_id:
            return qs.filter(profile__shop_id=shop_id)
        return qs.filter(id=self.request.user.id)

    def perform_create(self, serializer):
        user = serializer.save()
        record_audit(self.request.user, 'USER_CREATE', f'user:{user.id}', {'username': user.username}, self.request)

    def perform_update(self, serializer):
        user = serializer.save()
        record_audit(self.request.user, 'USER_UPDATE', f'user:{user.id}', {'username': user.username}, self.request)

    def perform_destroy(self, instance):
        if instance.id == self.request.user.id:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'detail': 'You cannot delete your own account.'})
        username = instance.username
        user_id = instance.id
        instance.delete()
        record_audit(self.request.user, 'USER_DELETE', f'user:{user_id}', {'username': username}, self.request)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminRole])
    def approve(self, request, pk=None):
        user = self.get_object()
        profile, _ = UserProfile.objects.get_or_create(user=user)
        if request.data.get('role'):
            profile.role = request.data['role']
            user.is_staff = (profile.role == UserProfile.Role.ADMIN)
        if 'shop' in request.data:
            profile.shop_id = request.data.get('shop') or None
        profile.approval_status = UserProfile.ApprovalStatus.APPROVED
        profile.save()
        user.is_active = True
        user.save(update_fields=['is_active', 'is_staff'])
        record_audit(request.user, 'USER_APPROVE', f'user:{user.id}', {'role': profile.role}, request)

        if user.email:
            send_mail(
                subject='SmartStock POS — Account Approved',
                message=(
                    f'Hello {user.first_name or user.username},\n\n'
                    f'Your SmartStock POS account has been verified and approved as {profile.role}. '
                    'You can now sign in.\n'
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=True,
            )
        return Response(UserSerializer(user).data)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminRole])
    def reject(self, request, pk=None):
        user = self.get_object()
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.approval_status = UserProfile.ApprovalStatus.REJECTED
        profile.save(update_fields=['approval_status'])
        user.is_active = False
        user.save(update_fields=['is_active'])
        record_audit(request.user, 'USER_REJECT', f'user:{user.id}', request=request)

        if user.email:
            send_mail(
                subject='SmartStock POS — Account Verification Update',
                message=f'Hello {user.first_name or user.username},\n\nYour SmartStock POS registration request was declined by the administrator.',
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=True,
            )
        return Response(UserSerializer(user).data)


class StoreSettingsView(APIView):
    permission_classes = [IsAdminOrReadOnly]

    def get(self, request):
        settings_obj = StoreSettings.get_solo()
        return Response(StoreSettingsSerializer(settings_obj).data)

    def put(self, request):
        settings_obj = StoreSettings.get_solo()
        serializer = StoreSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        record_audit(request.user, 'SETTINGS_UPDATE', 'store_settings:1', request=request)
        return Response(serializer.data)

    def patch(self, request):
        return self.put(request)


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.select_related('user').all()
    serializer_class = AuditLogSerializer
    permission_classes = [IsAdminRole]


class NotificationViewSet(viewsets.ModelViewSet):
    queryset = Notification.objects.all()
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        qs = super().get_queryset()
        if is_admin_user(self.request.user):
            return qs.filter(Q(recipient=self.request.user) | Q(recipient__isnull=True))
        return qs.filter(recipient=self.request.user)

    @action(detail=True, methods=['post'], url_path='mark-read')
    def mark_read(self, request, pk=None):
        notif = self.get_object()
        notif.is_read = True
        notif.save(update_fields=['is_read'])
        return Response(NotificationSerializer(notif).data)

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({'detail': 'All notifications marked as read.'})

    @action(detail=False, methods=['post'], url_path='send-whatsapp')
    def send_whatsapp(self, request):
        if not is_admin_user(request.user):
            return Response({'detail': 'Admin privileges required.'}, status=status.HTTP_403_FORBIDDEN)
        phone = str(request.data.get('phone', '')).strip()
        message = str(request.data.get('message', '')).strip()
        if not phone or not message:
            return Response({'detail': 'Phone and message are required.'}, status=status.HTTP_400_BAD_REQUEST)
        result = send_whatsapp_message(phone, message)
        return Response({'status': result})

    @action(detail=False, methods=['post'], url_path='email-employees', permission_classes=[IsOwnerOrManager])
    def email_employees(self, request):
        subject = str(request.data.get('subject', '')).strip()
        message = str(request.data.get('message', '')).strip()
        employee_id = request.data.get('employee_id')
        shop_id = request.data.get('shop_id')

        if not subject or not message:
            return Response({'detail': 'Subject and message are required.'}, status=status.HTTP_400_BAD_REQUEST)

        users_qs = User.objects.select_related('profile').filter(is_active=True)
        if not is_admin_user(request.user):
            mgr_shop = get_user_shop_id(request.user)
            if mgr_shop:
                users_qs = users_qs.filter(profile__shop_id=mgr_shop)
        elif shop_id:
            users_qs = users_qs.filter(profile__shop_id=shop_id)

        if employee_id:
            users_qs = users_qs.filter(id=employee_id)

        targets = list(users_qs)
        if not targets:
            return Response({'detail': 'No matching employees found.'}, status=status.HTTP_404_NOT_FOUND)

        emailed = []
        for emp in targets:
            create_notification(
                category=Notification.Category.SYSTEM,
                title=subject,
                message=message,
                recipient=emp,
            )
            if emp.email:
                emailed.append(emp.email)

        if emailed:
            send_mail(
                subject=f'[SmartStock POS] {subject}',
                message=f'{message}\n\n— Sent by {request.user.username}',
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=emailed,
                fail_silently=True,
            )

        record_audit(
            request.user,
            'EMAIL_EMPLOYEES',
            'notifications',
            {'count': len(targets), 'emailed_count': len(emailed)},
            request,
        )
        return Response({
            'detail': f'Dispatched to {len(targets)} employee(s) ({len(emailed)} emailed).',
            'notified_count': len(targets),
            'emailed_count': len(emailed),
        })

    @action(detail=False, methods=['post'], url_path='password-reset')
    def password_reset(self, request):
        form = PasswordResetForm(data=request.data)
        if form.is_valid():
            form.save(
                request=request,
                use_https=request.is_secure(),
                email_template_name='registration/password_reset_email.html',
                subject_template_name='registration/password_reset_subject.txt',
                extra_email_context={'frontend_base_url': settings.FRONTEND_BASE_URL},
            )
            return Response({'detail': 'Password reset e-mail has been sent.'})
        return Response(form.errors, status=status.HTTP_400_BAD_REQUEST)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data['new_password'])
        request.user.save(update_fields=['password'])
        record_audit(request.user, 'PASSWORD_CHANGE', f'user:{request.user.id}', request=request)
        return Response({'detail': 'Password changed successfully.'})


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(email__iexact=email, is_active=True).first()

        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_url = f'{settings.FRONTEND_BASE_URL}/#/authentication/change-password/{uid}/{token}/'
            send_mail(
                subject='SmartStock POS password reset',
                message=(
                    'You requested a password reset for your SmartStock POS account.\n\n'
                    f'Open this link to choose a new password:\n{reset_url}\n\n'
                    'If you did not request this, ignore this email.'
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )
            record_audit(user, 'PASSWORD_RESET_REQUEST', f'user:{user.id}', request=request)

        return Response({'detail': 'If the email exists, password reset instructions have been sent.'})


class ResendLoginOtpView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        challenge_id = request.data.get('challenge_id')
        try:
            old_challenge = EmailOtpChallenge.objects.select_related('user').get(id=challenge_id)
        except EmailOtpChallenge.DoesNotExist:
            return Response({'detail': 'Login verification session is invalid.'}, status=status.HTTP_400_BAD_REQUEST)

        if old_challenge.consumed:
            return Response({'detail': 'Login verification session is no longer active.'}, status=status.HTTP_400_BAD_REQUEST)

        user = old_challenge.user
        old_challenge.consumed = True
        old_challenge.save(update_fields=['consumed'])

        code = f'{secrets.randbelow(900000) + 100000}'
        challenge = EmailOtpChallenge.objects.create(
            user=user,
            code_hash=hashlib.sha256(code.encode()).hexdigest(),
            expires_at=timezone.now() + timezone.timedelta(minutes=10),
        )
        send_mail(
            subject='Your new SmartStock POS login code',
            message=f'Your SmartStock POS verification code is {code}. It expires in 10 minutes.',
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[user.email],
            fail_silently=False,
        )
        email_name, email_domain = user.email.rsplit('@', 1)
        return Response({'challenge_id': challenge.id, 'masked_email': f'{email_name[:2]}***@{email_domain}'})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        uidb64 = request.data.get('uidb64') or request.data.get('uid', '')
        token = request.data.get('token', '')
        new_password = request.data.get('new_password', '')
        confirm_password = request.data.get('confirm_password', '')

        if new_password != confirm_password:
            return Response({'confirm_password': ['Passwords do not match.']}, status=status.HTTP_400_BAD_REQUEST)

        try:
            uid = urlsafe_base64_decode(uidb64).decode()
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist, UnicodeDecodeError):
            return Response({'detail': 'Password reset link is invalid.'}, status=status.HTTP_400_BAD_REQUEST)

        if not default_token_generator.check_token(user, token):
            return Response({'detail': 'Password reset link is invalid or has expired.'}, status=status.HTTP_400_BAD_REQUEST)

        form = SetPasswordForm(user, {'new_password1': new_password, 'new_password2': confirm_password})
        if not form.is_valid():
            return Response(form.errors, status=status.HTTP_400_BAD_REQUEST)

        form.save()
        record_audit(user, 'PASSWORD_RESET', f'user:{user.id}', request=request)
        return Response({'detail': 'Password reset successfully.'})


class ShopViewSet(viewsets.ModelViewSet):
    queryset = Shop.objects.select_related('owner', 'manager').all()
    serializer_class = ShopSerializer
    permission_classes = [IsAdminOrReadOnly]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.user.is_superuser:
            return qs
        if is_admin_user(self.request.user):
            return qs.filter(Q(owner=self.request.user) | Q(owner__isnull=True))
        shop_id = get_user_shop_id(self.request.user)
        return qs.filter(id=shop_id) if shop_id else qs.none()

    def perform_create(self, serializer):
        shop = serializer.save(owner=self.request.user)
        record_audit(self.request.user, 'SHOP_CREATE', f'shop:{shop.id}', {'name': shop.name}, self.request)


class ExpenseViewSet(viewsets.ModelViewSet):
    queryset = Expense.objects.select_related('shop', 'recorded_by').all()
    serializer_class = ExpenseSerializer
    permission_classes = [IsOwnerOrManager]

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
        return qs.filter(shop_id=shop_id) if shop_id else qs.filter(recorded_by=self.request.user)

    def perform_create(self, serializer):
        shop = serializer.validated_data.get('shop')
        if not shop and not is_admin_user(self.request.user):
            shop_id = get_user_shop_id(self.request.user)
            shop = Shop.objects.filter(id=shop_id).first() if shop_id else None
        expense = serializer.save(recorded_by=self.request.user, shop=shop)
        record_audit(self.request.user, 'EXPENSE_CREATE', f'expense:{expense.id}', {'amount': str(expense.amount)}, self.request)


class ShopDocumentViewSet(viewsets.ModelViewSet):
    queryset = ShopDocument.objects.select_related('shop', 'uploaded_by').all()
    serializer_class = ShopDocumentSerializer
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
        qs = qs.filter(shop_id=shop_id) if shop_id else qs.filter(uploaded_by=self.request.user)
        if get_user_role(self.request.user) == UserProfile.Role.GOODS_RECEIVER:
            qs = qs.filter(doc_type=ShopDocument.DocType.GOODS_RECEIVED)
        return qs

    def perform_create(self, serializer):
        shop = serializer.validated_data.get('shop')
        if not shop and not is_admin_user(self.request.user):
            shop_id = get_user_shop_id(self.request.user)
            shop = Shop.objects.filter(id=shop_id).first() if shop_id else None
        doc = serializer.save(uploaded_by=self.request.user, shop=shop)
        record_audit(self.request.user, 'DOCUMENT_UPLOAD', f'doc:{doc.id}', {'doc_type': doc.doc_type}, self.request)

    @action(detail=False, methods=['post'], url_path='check-expiry')
    def check_expiry(self, request):
        today = timezone.localdate()
        cutoff = today + timezone.timedelta(days=30)
        docs = ShopDocument.objects.select_related('shop').filter(
            expiry_date__isnull=False,
            expiry_date__lte=cutoff,
            expiry_alert_sent=False,
        )
        alerted = 0
        owner_emails = list(
            User.objects.filter(is_active=True, profile__role='ADMIN')
            .exclude(email='')
            .values_list('email', flat=True)
        )
        for doc in docs:
            days = (doc.expiry_date - today).days
            status_text = 'EXPIRED' if days < 0 else f'expires in {days} day(s)'
            shop_label = doc.shop.name if doc.shop else 'Head Office'
            title = f'Document {status_text}: {doc.title}'
            msg = f'{doc.get_doc_type_display()} "{doc.title}" ({shop_label}) {status_text} on {doc.expiry_date}.'
            create_notification(
                category=Notification.Category.DOCUMENT_EXPIRY,
                title=title,
                message=msg,
            )
            if owner_emails:
                send_mail(
                    subject=f'[SmartStock Compliance] {title}',
                    message=msg,
                    from_email=settings.DEFAULT_FROM_EMAIL,
                    recipient_list=owner_emails,
                    fail_silently=True,
                )
            doc.expiry_alert_sent = True
            doc.save(update_fields=['expiry_alert_sent'])
            alerted += 1

        return Response({'alerted_count': alerted})
