import base64
import re
from datetime import datetime

import requests
from django.conf import settings


class DarajaError(Exception):
    pass


def normalize_kenyan_phone(phone: str) -> str:
    """Normalize Kenyan phone numbers (07xx, 01xx, +2547xx, 2547xx) to 2547XXXXXXXX."""
    cleaned = re.sub(r'[\s\-+]', '', str(phone or '').strip())
    if cleaned.startswith('0') and len(cleaned) == 10:
        cleaned = '254' + cleaned[1:]
    elif cleaned.startswith('7') and len(cleaned) == 9:
        cleaned = '254' + cleaned
    elif cleaned.startswith('1') and len(cleaned) == 9:
        cleaned = '254' + cleaned

    if not re.fullmatch(r'254[17]\d{8}', cleaned):
        raise DarajaError('Invalid Kenyan M-Pesa phone number. Use format 2547XXXXXXXX or 07XXXXXXXX.')
    return cleaned


def map_result_code_to_status(result_code) -> str:
    code = str(result_code).strip()
    if code == '0':
        return 'success'
    if code == '1032':
        return 'cancelled'
    if code == '1037':
        return 'timeout'
    return 'failed'


class DarajaClient:
    def __init__(self):
        self.environment = (settings.MPESA_ENVIRONMENT or 'sandbox').lower()
        self.base_url = (
            'https://sandbox.safaricom.co.ke'
            if self.environment == 'sandbox'
            else 'https://api.safaricom.co.ke'
        )
        self.consumer_key = settings.MPESA_CONSUMER_KEY
        self.consumer_secret = settings.MPESA_CONSUMER_SECRET
        self.shortcode = settings.MPESA_SHORTCODE
        self.passkey = settings.MPESA_PASSKEY
        self.callback_url = settings.MPESA_CALLBACK_URL

    def is_configured(self) -> bool:
        return bool(
            self.consumer_key
            and self.consumer_secret
            and self.passkey
            and self.shortcode
            and self.callback_url
        )

    def get_access_token(self) -> str:
        url = f'{self.base_url}/oauth/v1/generate?grant_type=client_credentials'
        response = requests.get(url, auth=(self.consumer_key, self.consumer_secret), timeout=20)
        response.raise_for_status()
        data = response.json()
        token = data.get('access_token')
        if not token:
            raise DarajaError('Daraja OAuth response did not include an access_token.')
        return token

    def generate_password(self, timestamp: str) -> str:
        raw = f'{self.shortcode}{self.passkey}{timestamp}'
        return base64.b64encode(raw.encode('utf-8')).decode('utf-8')

    def stk_push(self, phone_number: str, amount, account_reference: str, transaction_desc: str = 'SmartStock POS'):
        normalized_phone = normalize_kenyan_phone(phone_number)
        access_token = self.get_access_token()
        timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
        password = self.generate_password(timestamp)

        url = f'{self.base_url}/mpesa/stkpush/v1/processrequest'
        payload = {
            'BusinessShortCode': self.shortcode,
            'Password': password,
            'Timestamp': timestamp,
            'TransactionType': 'CustomerPayBillOnline',
            'Amount': max(1, int(round(float(amount)))),
            'PartyA': normalized_phone,
            'PartyB': self.shortcode,
            'PhoneNumber': normalized_phone,
            'CallBackURL': self.callback_url,
            'AccountReference': account_reference[:12],
            'TransactionDesc': transaction_desc[:13],
        }
        response = requests.post(
            url,
            json=payload,
            headers={'Authorization': f'Bearer {access_token}'},
            timeout=20,
        )
        response.raise_for_status()
        return response.json()

    def stk_query(self, checkout_request_id: str):
        access_token = self.get_access_token()
        timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
        password = self.generate_password(timestamp)
        url = f'{self.base_url}/mpesa/stkpushquery/v1/query'
        payload = {
            'BusinessShortCode': self.shortcode,
            'Password': password,
            'Timestamp': timestamp,
            'CheckoutRequestID': checkout_request_id,
        }
        response = requests.post(
            url,
            json=payload,
            headers={'Authorization': f'Bearer {access_token}'},
            timeout=20,
        )
        response.raise_for_status()
        return response.json()