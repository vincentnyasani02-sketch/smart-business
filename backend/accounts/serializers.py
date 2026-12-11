from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from rest_framework import serializers

from .models import AuditLog, Expense, Notification, Shop, ShopDocument, StoreSettings, UserProfile
from .permissions import get_user_role

User = get_user_model()


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)
    confirm_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        if attrs['new_password'] != attrs['confirm_password']:
            raise serializers.ValidationError({'confirm_password': 'Passwords do not match.'})
        validate_password(attrs['new_password'], self.context['request'].user)
        if not self.context['request'].user.check_password(attrs['old_password']):
            raise serializers.ValidationError({'old_password': 'Current password is incorrect.'})
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True)
    phone = serializers.CharField(write_only=True, required=False, allow_blank=True)
    role = serializers.ChoiceField(
        choices=[
            (UserProfile.Role.CASHIER, 'Cashier'),
            (UserProfile.Role.GOODS_RECEIVER, 'Goods Receiver'),
            (UserProfile.Role.MANAGER, 'Shop Manager'),
        ],
        default=UserProfile.Role.CASHIER,
        write_only=True,
        required=False,
    )
    shop = serializers.PrimaryKeyRelatedField(
        queryset=Shop.objects.all(),
        required=False,
        allow_null=True,
        write_only=True,
    )

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name', 'password', 'phone', 'role', 'shop']

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        phone = validated_data.pop('phone', '')
        role = validated_data.pop('role', UserProfile.Role.CASHIER)
        shop = validated_data.pop('shop', None)
        user = User.objects.create_user(is_active=False, **validated_data)
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.role = role
        profile.shop = shop
        profile.approval_status = UserProfile.ApprovalStatus.PENDING
        profile.phone = phone
        profile.save(update_fields=['role', 'shop', 'approval_status', 'phone'])
        return user


class UserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    approval_status = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()
    shop = serializers.SerializerMethodField()
    shop_name = serializers.SerializerMethodField()
    two_factor_enabled = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'email',
            'first_name',
            'last_name',
            'is_staff',
            'is_active',
            'role',
            'approval_status',
            'shop',
            'shop_name',
            'phone',
            'two_factor_enabled',
            'date_joined',
        ]

    def get_role(self, obj):
        return get_user_role(obj)

    def get_approval_status(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.approval_status if profile else UserProfile.ApprovalStatus.APPROVED

    def get_phone(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.phone if profile else ''

    def get_shop(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.shop_id if profile else None

    def get_shop_name(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.shop.name if (profile and profile.shop) else ''

    def get_two_factor_enabled(self, obj):
        profile = getattr(obj, 'profile', None)
        return profile.two_factor_enabled if profile else False


class UserManageSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=UserProfile.Role.choices, default=UserProfile.Role.CASHIER)
    shop = serializers.PrimaryKeyRelatedField(queryset=Shop.objects.all(), required=False, allow_null=True)
    phone = serializers.CharField(required=False, allow_blank=True, default='')
    two_factor_enabled = serializers.BooleanField(required=False, default=True)

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'email',
            'first_name',
            'last_name',
            'password',
            'is_active',
            'role',
            'shop',
            'phone',
            'two_factor_enabled',
            'date_joined',
        ]
        read_only_fields = ['date_joined']

    def validate_password(self, value):
        if value:
            validate_password(value)
        return value

    def create(self, validated_data):
        role = validated_data.pop('role', UserProfile.Role.CASHIER)
        shop = validated_data.pop('shop', None)
        phone = validated_data.pop('phone', '')
        two_factor_enabled = validated_data.pop('two_factor_enabled', True)
        password = validated_data.pop('password', None)
        if not password:
            raise serializers.ValidationError({'password': 'Password is required when creating a user.'})
        user = User.objects.create_user(
            password=password,
            is_staff=(role == UserProfile.Role.ADMIN),
            **validated_data,
        )
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.role = role
        profile.shop = shop
        profile.phone = phone
        profile.two_factor_enabled = two_factor_enabled
        profile.save(update_fields=['role', 'shop', 'phone', 'two_factor_enabled'])
        return user

    def update(self, instance, validated_data):
        role = validated_data.pop('role', None)
        shop = validated_data.pop('shop', serializers.empty)
        phone = validated_data.pop('phone', None)
        two_factor_enabled = validated_data.pop('two_factor_enabled', None)
        password = validated_data.pop('password', None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        if role is not None:
            instance.is_staff = (role == UserProfile.Role.ADMIN)
        if password:
            instance.set_password(password)
        instance.save()

        profile, _ = UserProfile.objects.get_or_create(user=instance)
        if role is not None:
            profile.role = role
        if shop is not serializers.empty:
            profile.shop = shop
        if phone is not None:
            profile.phone = phone
        if two_factor_enabled is not None:
            profile.two_factor_enabled = two_factor_enabled
        profile.save()
        return instance

    def to_representation(self, instance):
        return UserSerializer(instance).data


class ShopSerializer(serializers.ModelSerializer):
    owner_name = serializers.CharField(source='owner.username', read_only=True, default='')
    manager_name = serializers.CharField(source='manager.username', read_only=True, default='')
    staff_count = serializers.IntegerField(source='staff.count', read_only=True)

    class Meta:
        model = Shop
        fields = [
            'id',
            'name',
            'code',
            'location',
            'phone',
            'email',
            'owner',
            'owner_name',
            'manager',
            'manager_name',
            'staff_count',
            'is_active',
            'created_at',
        ]
        read_only_fields = ['owner', 'created_at']


class ExpenseSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')
    recorded_by_name = serializers.CharField(source='recorded_by.username', read_only=True, default='')

    class Meta:
        model = Expense
        fields = [
            'id',
            'shop',
            'shop_name',
            'recorded_by',
            'recorded_by_name',
            'category',
            'title',
            'amount',
            'expense_date',
            'notes',
            'created_at',
        ]
        read_only_fields = ['recorded_by', 'created_at']


class ShopDocumentSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source='shop.name', read_only=True, default='')
    uploaded_by_name = serializers.CharField(source='uploaded_by.username', read_only=True, default='')
    days_to_expiry = serializers.SerializerMethodField()
    expiry_status = serializers.SerializerMethodField()

    class Meta:
        model = ShopDocument
        fields = [
            'id',
            'shop',
            'shop_name',
            'uploaded_by',
            'uploaded_by_name',
            'doc_type',
            'title',
            'reference_number',
            'file',
            'issue_date',
            'expiry_date',
            'expiry_alert_sent',
            'days_to_expiry',
            'expiry_status',
            'notes',
            'created_at',
        ]
        read_only_fields = ['uploaded_by', 'expiry_alert_sent', 'created_at']

    def get_days_to_expiry(self, obj):
        if not obj.expiry_date:
            return None
        return (obj.expiry_date - timezone.localdate()).days

    def get_expiry_status(self, obj):
        days = self.get_days_to_expiry(obj)
        if days is None:
            return 'no_expiry'
        if days < 0:
            return 'expired'
        if days <= 30:
            return 'expiring_soon'
        return 'valid'


class StoreSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = StoreSettings
        fields = [
            'id',
            'business_name',
            'tagline',
            'phone',
            'email',
            'address',
            'kra_pin',
            'etims_cu_serial',
            'vat_rate',
            'currency',
            'low_stock_threshold',
            'refund_contact',
            'receipt_footer',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']


class AuditLogSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True, default='system')

    class Meta:
        model = AuditLog
        fields = ['id', 'username', 'action', 'resource', 'details', 'ip_address', 'created_at']


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ['id', 'category', 'title', 'message', 'is_read', 'whatsapp_status', 'created_at']
        read_only_fields = ['category', 'title', 'message', 'whatsapp_status', 'created_at']
