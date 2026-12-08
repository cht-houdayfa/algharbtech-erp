"""CMI (Centre Monétique Interbancaire) 3D Pay Hosting: pure helpers, unit-tested on their own.

The customer's browser posts a signed form to CMI's payment page; CMI then posts the result to our
callback URL (server to server) with its own signature, and expects a one-line answer.
Signature "ver3", as in CMI's merchant kit (SendData.php / callback.php):
  1. every posted field except HASH and encoding, sorted by name with PHP's natcasesort;
  2. each value with "\\" doubled and "|" escaped as "\\|", followed by "|";
  3. the store key (escaped the same way) appended;
  4. SHA-512 of the UTF-8 text, base64 of the raw digest.
Confirm once against CMI's test platform with the merchant's test store before going live.
"""
import base64
import hashlib
import hmac
import html
import re
from decimal import ROUND_HALF_UP, Decimal

TEST_GATEWAY = "https://testpayment.cmi.co.ma/fim/est3Dgate"
LIVE_GATEWAY = "https://payment.cmi.co.ma/fim/est3Dgate"
MAD = "504"  # ISO 4217 numeric code CMI expects
EXCLUDED = {"hash", "encoding"}

# Answers CMI expects from the callback.
CAPTURE = "ACTION=POSTAUTH"   # approved and authentic: capture the pre-authorisation
ACKNOWLEDGE = "APPROVED"      # authentic decline: noted, nothing to capture
REFUSE = "FAILURE"            # bad signature, unknown order or wrong amount

_CHUNK = re.compile(r"(\d+)")


def _natkey(name):
    """Sort key close to PHP's strnatcasecmp: digit runs compare as numbers, the rest upper-cased."""
    return [(0, int(part), "") if part.isdigit() else (1, 0, part.upper())
            for part in _CHUNK.split(name.strip()) if part != ""]


def natcasesort(names):
    return sorted(names, key=_natkey)


def escape(value):
    return value.replace("\\", "\\\\").replace("|", "\\|")


def _digest(params, store_key, transform):
    text = ""
    for name in natcasesort(params):
        if name.lower() in EXCLUDED:
            continue
        value = params[name]
        text += escape(transform("" if value is None else str(value))) + "|"
    text += escape(store_key)
    return base64.b64encode(hashlib.sha512(text.encode("utf-8")).digest()).decode("ascii")


def sign(params, store_key):
    """HASH of the form posted to CMI (values exactly as posted)."""
    return _digest(params, store_key, lambda value: value)


def _received(value):
    # callback.php hashes the received values without their last newline and HTML-entity-decoded.
    if value.endswith("\r\n"):
        value = value[:-2]
    elif value.endswith("\n"):
        value = value[:-1]
    return html.unescape(value)


def verify(params, store_key):
    """True when a callback (or okUrl/failUrl post) carries CMI's valid signature."""
    received = params.get("HASH") or params.get("hash") or ""
    expected = _digest(params, store_key, _received)
    return bool(received) and hmac.compare_digest(received, expected)


def format_amount(amount):
    """1068 -> '1068.00' (two decimals, half up, no thousands separator)."""
    return str(Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def clean(value, size):
    """CMI rejects some characters in free text; keep it plain and short."""
    value = re.sub(r"[<>\"'&|\\\r\n\t]+", " ", value or "").strip()
    return re.sub(r"\s{2,}", " ", value)[:size]


def request_fields(*, client_id, store_key, oid, amount, ok_url, fail_url, callback_url, shop_url,
                   email, name, lang, rnd, company=""):
    """The signed form the browser posts to CMI's payment page."""
    fields = {
        "clientid": client_id,
        "storetype": "3D_PAY_HOSTING",
        "TranType": "PreAuth",
        "amount": format_amount(amount),
        "currency": MAD,
        "oid": oid,
        "okUrl": ok_url,
        "failUrl": fail_url,
        "callbackUrl": callback_url,
        "shopurl": shop_url,
        "lang": lang if lang in ("ar", "fr", "en") else "fr",
        "email": clean(email, 64),
        "BillToName": clean(name, 64) or "Client",
        "BillToCompany": clean(company, 64),
        "rnd": rnd,
        "hashAlgorithm": "ver3",
        "encoding": "UTF-8",
        "CallbackResponse": "true",
        "AutoRedirect": "true",
        "refreshtime": "5",
    }
    fields["HASH"] = sign(fields, store_key)
    return fields


def outcome(params):
    """'approved' or 'declined' for an authentic callback."""
    code = str(params.get("ProcReturnCode") or params.get("ReturnCode") or "")
    return "approved" if code == "00" else "declined"
