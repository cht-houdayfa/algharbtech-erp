"""Payment plans and cheques of school fees: pure helpers (no Odoo)."""
import re
from calendar import monthrange
from datetime import date

FREQUENCIES = ("monthly", "quarterly", "yearly")
PERIOD_COUNT = {"quarterly": 3, "yearly": 1}


def periods(months, frequency):
    """Splits the months of a school year into the plan's periods: one per month, three (the longest first:
    Sep-Dec, Jan-Mar, Apr-Jun) or one."""
    months = list(months)
    if frequency not in PERIOD_COUNT or not months:
        return [[m] for m in months]
    count = min(PERIOD_COUNT[frequency], len(months))
    size, extra = divmod(len(months), count)
    result, start = [], 0
    for i in range(count):
        end = start + size + (1 if i < extra else 0)
        result.append(months[start:end])
        start = end
    return result


def months_to_bill(months, frequency, month):
    """The months billed together when billing ``month``: the rest of its period (from ``month`` on)."""
    for period in periods(months, frequency):
        if month in period:
            return [m for m in period if m >= month]
    return [month]


def add_months(value: date, count: int) -> date:
    total = value.year * 12 + value.month - 1 + count
    year, month = divmod(total, 12)
    month += 1
    return date(year, month, min(value.day, monthrange(year, month)[1]))


def next_number(number: str, step: int) -> str:
    """The number of a later cheque of the same book: its last digits plus ``step``, keeping leading zeros."""
    match = re.search(r"(\d+)(\D*)$", number or "")
    if not match:
        return number
    digits = match.group(1)
    bumped = str(int(digits) + step).zfill(len(digits))
    return number[:match.start(1)] + bumped + match.group(2)


def cheque_series(first_number: str, first_date: date, count: int, every_months: int = 1):
    """[(number, date)] of ``count`` cheques of one book, one every ``every_months`` months."""
    count = max(1, min(int(count or 1), 12))
    return [(next_number(first_number, i), add_months(first_date, i * every_months)) for i in range(count)]
