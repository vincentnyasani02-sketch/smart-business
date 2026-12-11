from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver


class Shop(models.Model):
    name = models.CharField(max_length=150, unique=True)
    code = models.CharField(max_length=30, unique=True)
    location = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_shops',
    )
    manager = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='managed_shops',
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} ({self.code})'


class UserProfile(models.Model):
    class Role(models.TextChoices):
        ADMIN = 'ADMIN', 'Owner / Super Admin'
        MANAGER = 'MANAGER', 'Shop Manager'
        GOODS_RECEIVER = 'GOODS_RECEIVER', 'Goods Receiver'
        CASHIER = 'CASHIER', 'Cashier'

    class ApprovalStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending Verification'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='profile',
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.CASHIER)
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.APPROVED,
    )
    shop = models.ForeignKey(
        Shop,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='staff',
    )
    phone = models.CharField(max_length=20, blank=True)
    two_factor_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.user.username} ({self.role})'


@receiver(post_save, sender=get_user_model())
def ensure_user_profile(sender, instance, created, **kwargs):
    if created:
        default_role = (
            UserProfile.Role.ADMIN
            if (instance.is_superuser or instance.is_staff)
            else UserProfile.Role.CASHIER
        )
        UserProfile.objects.get_or_create(user=instance, defaults={'role': default_role, 'two_factor_enabled': True})


class EmailOtpChallenge(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='email_otp_challenges',
    )
    code_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    consumed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'OTP challenge for {self.user.username}'


class StoreSettings(models.Model):
    business_name = models.CharField(max_length=200, default='SmartStock POS')
    tagline = models.CharField(max_length=255, default='Smart Business. Smarter Inventory.')
    phone = models.CharField(max_length=30, default='+254 700 000 000')
    email = models.EmailField(default='info@smartstockpos.co.ke')
    address = models.CharField(max_length=255, default='Nairobi, Kenya')
    kra_pin = models.CharField(max_length=30, blank=True)
    etims_cu_serial = models.CharField(max_length=50, blank=True, default='KRAMW0000001')
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('16.00'))
    currency = models.CharField(max_length=10, default='KES')
    low_stock_threshold = models.PositiveIntegerField(default=5)
    refund_contact = models.CharField(
        max_length=255,
        blank=True,
        default='Returns & Refunds: Present original receipt within 7 days or contact store support.',
    )
    receipt_footer = models.CharField(
        max_length=255,
        default='Thank you for shopping with us!',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = 'Store settings'

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return self.business_name


class AuditLog(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs',
    )
    action = models.CharField(max_length=100, db_index=True)
    resource = models.CharField(max_length=100, blank=True)
    details = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.action} by {self.user or "system"} @ {self.created_at}'


class Notification(models.Model):
    class Category(models.TextChoices):
        LOW_STOCK = 'LOW_STOCK', 'Low Stock'
        PAYMENT_ALERT = 'PAYMENT_ALERT', 'Payment Alert'
        DOCUMENT_EXPIRY = 'DOCUMENT_EXPIRY', 'Document Expiry'
        SYSTEM = 'SYSTEM', 'System'

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications',
    )
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.SYSTEM)
    title = models.CharField(max_length=150)
    message = models.TextField()
    is_read = models.BooleanField(default=False, db_index=True)
    whatsapp_status = models.CharField(max_length=30, default='not_sent')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'[{self.category}] {self.title}'


class Expense(models.Model):
    class Category(models.TextChoices):
        RENT = 'RENT', 'Rent'
        UTILITIES = 'UTILITIES', 'Utilities'
        SALARIES = 'SALARIES', 'Salaries'
        SUPPLIES = 'SUPPLIES', 'Supplies'
        MAINTENANCE = 'MAINTENANCE', 'Maintenance'
        OTHER = 'OTHER', 'Other'

    shop = models.ForeignKey(Shop, on_delete=models.SET_NULL, null=True, blank=True, related_name='expenses')
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='recorded_expenses',
    )
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.OTHER)
    title = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    expense_date = models.DateField()
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-expense_date', '-created_at']

    def __str__(self):
        return f'{self.title} - {self.amount}'


class ShopDocument(models.Model):
    class DocType(models.TextChoices):
        GOODS_RECEIVED = 'GOODS_RECEIVED', 'Goods Received Note'
        LICENSE = 'LICENSE', 'Business License'
        PERMIT = 'PERMIT', 'County / Health Permit'
        INSURANCE = 'INSURANCE', 'Insurance Certificate'
        TAX_CERT = 'TAX_CERT', 'KRA / Tax Compliance'
        INVOICE = 'INVOICE', 'Supplier Invoice'
        OTHER = 'OTHER', 'Other Formal Document'

    shop = models.ForeignKey(Shop, on_delete=models.SET_NULL, null=True, blank=True, related_name='documents')
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='uploaded_documents',
    )
    doc_type = models.CharField(max_length=25, choices=DocType.choices, default=DocType.OTHER)
    title = models.CharField(max_length=200)
    reference_number = models.CharField(max_length=100, blank=True)
    file = models.FileField(upload_to='documents/%Y/%m/', null=True, blank=True)
    issue_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True, db_index=True)
    expiry_alert_sent = models.BooleanField(default=False)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.title} ({self.doc_type})'
