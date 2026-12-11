import os
import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail

from .models import Notification, StoreSettings, UserProfile


def send_whatsapp_message(to_phone: str, text: str) -> str:
    """
    Send a WhatsApp Business Cloud API message when credentials are configured.
    Returns 'sent', 'not_configured', or 'failed'.
    """
    token = os.getenv('WHATSAPP_ACCESS_TOKEN', '').strip()
    phone_id = os.getenv('WHATSAPP_PHONE_NUMBER_ID', '').strip()
    if not token or not phone_id or not to_phone:
        return 'not_configured'

    url = f'https://graph.facebook.com/v19.0/{phone_id}/messages'
    payload = {
        'messaging_product': 'whatsapp',
        'to': to_phone.replace('+', '').strip(),
        'type': 'text',
        'text': {'body': text},
    }
    try:
        res = requests.post(
            url,
            json=payload,
            headers={'Authorization': f'Bearer {token}'},
            timeout=10,
        )
        return 'sent' if res.ok else 'failed'
    except requests.RequestException:
        return 'failed'


def send_low_stock_admin_email(title: str, message: str):
    User = get_user_model()
    recipients = set(
        User.objects.filter(is_active=True, profile__role=UserProfile.Role.ADMIN)
        .exclude(email='')
        .values_list('email', flat=True)
    )
    store = StoreSettings.get_solo()
    if store.email:
        recipients.add(store.email)
    if not recipients:
        return
    send_mail(
        subject=f'[SmartStock Alert] {title}',
        message=f'{message}\n\nPlease log in to SmartStock POS to restock this item.',
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=list(recipients),
        fail_silently=True,
    )


def create_notification(category: str, title: str, message: str, recipient=None, notify_whatsapp: bool = False):
    wa_status = 'not_sent'
    if notify_whatsapp:
        store = StoreSettings.get_solo()
        wa_status = send_whatsapp_message(store.phone, f'{title}: {message}')

    if category == Notification.Category.LOW_STOCK:
        send_low_stock_admin_email(title, message)

    return Notification.objects.create(
        recipient=recipient,
        category=category,
        title=title,
        message=message,
        whatsapp_status=wa_status,
    )
