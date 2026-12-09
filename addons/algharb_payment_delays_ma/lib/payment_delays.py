"""Moroccan payment terms and late-payment fines (Code de commerce art. 78-1 ff., law 69-21, decree 2-23-1059).

Pure functions, tested without Odoo. Rules, as published by the DGI and the press in 2023-2025:
- Without an agreed term an invoice is due 60 days after its date; an agreed term may not exceed 120 days.
- A late payer owes a fine on the amount paid late (or still unpaid), including VAT:
  the Bank Al-Maghrib policy rate for the first month of delay, plus 0.85 % for each further month
  or fraction of a month.
- Invoices issued before 2025-01-01 of 10,000 MAD or less are not subject to the fine.
"""
from calendar import monthrange
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

DEFAULT_TERM_DAYS = 60
MAX_TERM_DAYS = 120
EXTRA_MONTH_RATE = Decimal("0.0085")
SMALL_INVOICE_DATE = date(2025, 1, 1)
SMALL_INVOICE_AMOUNT = Decimal("10000")
CENT = Decimal("0.01")


class PaymentDelayError(ValueError):
    pass


def _d(value):
    return value if isinstance(value, Decimal) else Decimal(str(value or 0))


def _money(value):
    return _d(value).quantize(CENT, rounding=ROUND_HALF_UP)


def legal_due_date(invoice_date, agreed_due=None):
    """Due date the law accepts: the agreed one, capped at 120 days; 60 days when nothing was agreed."""
    if not invoice_date:
        raise PaymentDelayError("invoice date required")
    cap = invoice_date + timedelta(days=MAX_TERM_DAYS)
    if agreed_due is None:
        return invoice_date + timedelta(days=DEFAULT_TERM_DAYS)
    return min(max(agreed_due, invoice_date), cap)


def add_months(day, months):
    month = day.month - 1 + months
    year = day.year + month // 12
    month = month % 12 + 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def months_late(due, paid):
    """Months of delay, any started month counting as a whole one (0 when paid by the due date)."""
    if paid <= due:
        return 0
    months = 1
    while add_months(due, months) < paid:
        months += 1
    return months


def fine_rate(months, policy_rate):
    """Fine rate for a delay: the policy rate for the first month, + 0.85 % per further month."""
    if months <= 0:
        return Decimal("0")
    return _d(policy_rate) + EXTRA_MONTH_RATE * (months - 1)


def is_exempt(invoice_date, amount_total):
    return invoice_date < SMALL_INVOICE_DATE and _d(amount_total) <= SMALL_INVOICE_AMOUNT


@dataclass
class Situation:
    due_date: date
    amount_total: Decimal
    paid_in_term: Decimal = Decimal("0.00")
    paid_late: Decimal = Decimal("0.00")  # paid late during the period
    paid_late_before: Decimal = Decimal("0.00")  # paid late before the period
    unpaid: Decimal = Decimal("0.00")  # still unpaid at the end of the period
    months_late: int = 0  # longest delay counted so far
    fine_total: Decimal = Decimal("0.00")  # fine accrued from the due date to the end of the period
    exempt: bool = False
    details: list = field(default_factory=list)

    @property
    def in_scope(self):
        """To be declared for the period: paid late during it, or overdue and still unpaid at its end."""
        return not self.exempt and (self.paid_late > 0 or self.unpaid > 0 and self.months_late > 0)


def situation(invoice_date, due_date, amount_total, payments, period_start, period_end, policy_rate):
    """Situation of one invoice at the end of a period.

    payments: [(date, amount)] settled against the invoice (payments, credit notes), any order.
    Amounts paid after the period are treated as unpaid at its end.
    """
    if period_start > period_end:
        raise PaymentDelayError("period start after its end")
    amount_total = _money(abs(_d(amount_total)))
    result = Situation(due_date=due_date, amount_total=amount_total, exempt=is_exempt(invoice_date, amount_total))
    remaining = amount_total
    fine = Decimal("0")
    for pay_date, amount in sorted(payments, key=lambda p: p[0]):
        if pay_date > period_end or remaining <= 0:
            continue
        amount = min(_money(amount), remaining)
        remaining -= amount
        months = months_late(due_date, pay_date)
        if months == 0:
            result.paid_in_term += amount
            continue
        if pay_date >= period_start:
            result.paid_late += amount
        else:
            result.paid_late_before += amount
        result.months_late = max(result.months_late, months)
        fine += amount * fine_rate(months, policy_rate)
        result.details.append((pay_date, amount, months))
    result.unpaid = remaining
    if remaining > 0:
        months = months_late(due_date, period_end)
        if months:
            result.months_late = max(result.months_late, months)
            fine += remaining * fine_rate(months, policy_rate)
    result.fine_total = Decimal("0.00") if result.exempt else _money(fine)
    return result


def quarter_dates(year, quarter):
    if quarter not in (1, 2, 3, 4):
        raise PaymentDelayError("quarter must be 1 to 4")
    start = date(year, 3 * quarter - 2, 1)
    end = add_months(start, 3) - timedelta(days=1)
    return start, end


def filing_deadline(period_end):
    """The declaration (and the fine) is due by the end of the month after the quarter."""
    first_next = period_end + timedelta(days=1)
    return add_months(first_next, 1) - timedelta(days=1)
