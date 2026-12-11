from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    AuditLogViewSet,
    ChangePasswordView,
    ExpenseViewSet,
    LoginView,
    LogoutView,
    NotificationViewSet,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    ProfileView,
    RegisterView,
    ResendLoginOtpView,
    ShopDocumentViewSet,
    ShopViewSet,
    StoreSettingsView,
    UserViewSet,
    VerifyLoginOtpView,
)

router = DefaultRouter()
router.register('users', UserViewSet, basename='user')
router.register('shops', ShopViewSet, basename='shop')
router.register('expenses', ExpenseViewSet, basename='expense')
router.register('documents', ShopDocumentViewSet, basename='document')
router.register('audit-logs', AuditLogViewSet, basename='audit-log')
router.register('notifications', NotificationViewSet, basename='notification')

urlpatterns = [
    path('register/', RegisterView.as_view(), name='register'),
    path('login/', LoginView.as_view(), name='login'),
    path('logout/', LogoutView.as_view(), name='logout'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('profile/', ProfileView.as_view(), name='profile'),
    path('change-password/', ChangePasswordView.as_view(), name='change_password'),
    path('password-reset/', PasswordResetRequestView.as_view(), name='password_reset_request'),
    path('password-reset-confirm/', PasswordResetConfirmView.as_view(), name='password_reset_confirm'),
    path('settings/', StoreSettingsView.as_view(), name='store_settings'),
    path('verify-otp/', VerifyLoginOtpView.as_view(), name='verify_otp'),
    path('resend-otp/', ResendLoginOtpView.as_view(), name='resend_otp'),
    path('', include(router.urls)),
]
