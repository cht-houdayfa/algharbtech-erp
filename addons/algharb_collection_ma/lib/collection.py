"""Customer receivables: ageing buckets and reminder levels. Pure functions, tested without Odoo."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

BUCKETS = ("current", "d1_30", "d31_60", "d61_90", "d90_plus")
# Days after the due date when each reminder level becomes due: friendly reminder, firm reminder, formal notice.
DEFAULT_LEVEL_DAYS = (7, 30, 60)
MAX_LEVEL = 3
MIN_GAP_DAYS = 7  # never two reminders to the same customer within a week


class CollectionError(ValueError):
    pass


def _d(value):
    return value if isinstance(value, Decimal) else Decimal(str(value or 0))


def days_overdue(due, today):
    return max((today - due).days, 0) if due else 0


def bucket(days):
    if days <= 0:
        return "current"
    if days <= 30:
        return "d1_30"
    if days <= 60:
        return "d31_60"
    if days <= 90:
        return "d61_90"
    return "d90_plus"


def check_level_days(level_days):
    days = tuple(int(d) for d in level_days)
    if len(days) != MAX_LEVEL or days[0] < 1 or any(b <= a for a, b in zip(days, days[1:])):
        raise CollectionError("reminder days must be three increasing numbers from 1")
    return days


def next_level(days, level, last_reminder=None, today=None, level_days=DEFAULT_LEVEL_DAYS, promise=None):
    """Reminder level an invoice now calls for, or None.

    days: days overdue; level: last level sent for it (0 = none); promise: payment date promised by the customer.
    """
    level_days = check_level_days(level_days)
    if level >= MAX_LEVEL or days <= 0:
        return None
    if promise and today and promise >= today:
        return None
    if last_reminder and today and (today - last_reminder).days < MIN_GAP_DAYS:
        return None
    reached = sum(1 for d in level_days if days >= d)
    return level + 1 if reached > level else None


@dataclass
class Ageing:
    total: Decimal = Decimal("0")
    overdue: Decimal = Decimal("0")
    oldest_days: int = 0
    buckets: dict = field(default_factory=lambda: {b: Decimal("0") for b in BUCKETS})

    def add(self, due, residual, today):
        days = days_overdue(due, today)
        amount = _d(residual)
        self.total += amount
        self.buckets[bucket(days)] += amount
        if days > 0:
            self.overdue += amount
            self.oldest_days = max(self.oldest_days, days)
        return days


def ageing(rows, today):
    """rows: [(due_date, residual)] -> Ageing"""
    result = Ageing()
    for due, residual in rows:
        result.add(due, residual, today)
    return result


def net_overdue(overdue, credits):
    """Overdue amount once the customer's open credits (credit notes, payments not yet matched) are deducted."""
    return max(_d(overdue) - _d(credits), Decimal("0"))


def customer_level(levels, overdue, credits=0):
    """Level of the reminder a customer now calls for: the highest its invoices call for,
    none when its open credits already cover the overdue amount."""
    levels = [level for level in levels if level]
    if not levels or net_overdue(overdue, credits) <= 0:
        return None
    return max(levels)


def promise_is_valid(promise, today, max_days=120):
    """A promised payment date: from today, at most four months ahead."""
    return isinstance(promise, date) and today <= promise <= today + timedelta(days=max_days)
