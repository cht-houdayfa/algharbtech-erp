"""Bank Al-Maghrib reference exchange rates. Pure functions, tested without Odoo.

Bank Al-Maghrib publishes every working day, around 12:30 Morocco time, the reference rate ("cours de
référence", the average of the interbank market) of the dirham against the main currencies. Its developer
portal serves them as JSON once a subscription key is obtained: one row per currency with the currency
code ("libDevise"), the number of units quoted ("uniteDevise", 100 for the yen for instance) and the
average rate in dirhams for those units ("moyen").
"""
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

# Endpoint and header of the Bank Al-Maghrib API portal (Azure API Management). Both are settings in Odoo,
# so a change on the bank's side needs no new release.
DEFAULT_URL = "https://api.centralbankofmorocco.ma/cours/Version1/api/CoursVirement"
KEY_HEADER = "Ocp-Apim-Subscription-Key"

# Currencies offered first in the screens: Morocco's main trading and remittance currencies.
COMMON = ("EUR", "USD", "GBP", "CHF", "CAD", "SAR", "AED", "CNY", "JPY", "TRY", "QAR", "KWD", "DKK", "SEK", "NOK")

MIN_RATE = Decimal("0.0001")
MAX_RATE = Decimal("100000")
PUBLICATION_HOUR = 12  # local time; earlier in the day, yesterday's rate is the latest one
PLACES = Decimal("0.000001")


class KeyRefused(Exception):
    """The bank answered 401/403 to the subscription key."""


class RateError(ValueError):
    pass


def _dec(value):
    try:
        result = value if isinstance(value, Decimal) else Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, AttributeError):
        raise RateError("not a number") from None
    if not result.is_finite():
        raise RateError("not a number")
    return result


def check_rate(value):
    """A rate in dirhams for one unit of currency, typed by a user or read from the bank."""
    rate = _dec(value)
    if rate < MIN_RATE or rate > MAX_RATE:
        raise RateError("rate out of range")
    return rate


def parse_rates(payload, wanted=None):
    """Bank Al-Maghrib JSON -> {currency code: dirhams for one unit}. Rows the bank leaves incomplete are skipped.

    payload: a list of rows, or one row; wanted: codes to keep (all when None)."""
    rows = payload if isinstance(payload, list) else [payload] if isinstance(payload, dict) else []
    rates = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("libDevise") or "").strip().upper()
        if len(code) != 3 or (wanted is not None and code not in wanted):
            continue
        try:
            units = _dec(row.get("uniteDevise") or 1)
            average = _dec(row.get("moyen"))
            if units <= 0:
                continue
            rates[code] = check_rate(average / units)
        except RateError:
            continue
    return rates


def rate_date(payload, fallback):
    """Day the bank's rows are for (their "date" field, e.g. "2026-12-09T12:30:00"), else fallback."""
    rows = payload if isinstance(payload, list) else [payload]
    for row in rows:
        if isinstance(row, dict) and isinstance(row.get("date"), str) and len(row["date"]) >= 10:
            try:
                return date.fromisoformat(row["date"][:10])
            except ValueError:
                continue
    return fallback


def odoo_rate(mad_per_unit):
    """Odoo stores, for a company in dirhams, the units of currency one dirham buys: 1 / (dirhams per unit)."""
    return float((Decimal(1) / check_rate(mad_per_unit)).quantize(Decimal("0.000000000001"), ROUND_HALF_UP))


def mad_per_unit(odoo_value):
    """Inverse of odoo_rate, rounded to six places for display."""
    value = _dec(odoo_value)
    if value <= 0:
        raise RateError("rate out of range")
    return (Decimal(1) / value).quantize(PLACES, ROUND_HALF_UP)


def change_pct(previous, current):
    if not previous:
        return None
    return float(((_dec(current) - _dec(previous)) / _dec(previous) * 100).quantize(Decimal("0.01"), ROUND_HALF_UP))


def expected_day(now_local):
    """Latest working day whose rate should be published at this local datetime (weekends carry Friday's)."""
    day = now_local.date()
    if now_local.hour < PUBLICATION_HOUR:
        day -= timedelta(days=1)
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    return day
