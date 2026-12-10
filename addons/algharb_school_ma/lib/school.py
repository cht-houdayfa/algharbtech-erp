"""Pure helpers of the school fees, tested without Odoo."""
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

MASSAR_RE = re.compile(r"^[A-Z][0-9]{9}$")


def normalize_massar(code) -> str:
    """Massar codes are a capital letter and nine digits, e.g. G134567890."""
    return re.sub(r"\s", "", str(code or "")).upper()


def valid_massar(code) -> bool:
    return bool(MASSAR_RE.match(normalize_massar(code)))


def month_start(value: date) -> date:
    return value.replace(day=1)


def school_months(start: date, end: date) -> list:
    """First day of each month of a school year, both ends included."""
    months, current = [], month_start(start)
    while current <= end:
        months.append(current)
        current = date(current.year + (current.month == 12), current.month % 12 + 1, 1)
    return months


def combined_discount(*percents) -> Decimal:
    """Discounts applied one after the other (10 % sibling then 50 % scholarship = 55 %), at most 100 %."""
    remaining = Decimal("1")
    for pct in percents:
        pct = min(max(Decimal(str(pct or 0)), Decimal("0")), Decimal("100"))
        remaining *= Decimal("1") - pct / Decimal("100")
    return ((Decimal("1") - remaining) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def sibling_discounts(children, percent) -> dict:
    """Sibling discount by child key: none for the first child, `percent` for the next ones.

    children: (key, rank) pairs, the lowest rank being the first child (e.g. the earliest enrolled).
    """
    ordered = sorted(children, key=lambda c: c[1])
    return {key: (Decimal("0") if i == 0 else Decimal(str(percent or 0))) for i, (key, _rank) in enumerate(ordered)}


def net_amount(amount, discount_pct) -> Decimal:
    amount = Decimal(str(amount or 0))
    return (amount * (Decimal("1") - Decimal(str(discount_pct or 0)) / Decimal("100"))).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP)
