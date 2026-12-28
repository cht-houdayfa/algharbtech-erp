"""Leave rules of the Moroccan Labour Code, without Odoo (art. 231, 232, 240, 269, 271, 274)."""
import datetime

# Working days granted for family events (art. 274), by the reason the employee picks.
SPECIAL = {"marriage": 4, "child_marriage": 2, "death_close": 3, "death_relative": 2, "circumcision": 2,
           "surgery": 2}
BIRTH_DAYS = 3             # art. 269
MATERNITY_DAYS = 98        # art. 152: fourteen weeks
CERTIFICATE_AFTER = 4      # art. 271: a medical certificate when sickness lasts more than four days
# Public holidays on fixed Gregorian dates (month, day). The religious ones follow the Hijri calendar and are
# entered each year by HR.
FIXED_HOLIDAYS = [(1, 1), (1, 11), (1, 14), (5, 1), (7, 30), (8, 14), (8, 20), (8, 21), (10, 31), (11, 6), (11, 18)]


def add_months(day, months):
    month = day.month - 1 + months
    year, month = day.year + month // 12, month % 12 + 1
    following = datetime.date(year + month // 12, month % 12 + 1, 1)
    return datetime.date(year, month, min(day.day, (following - datetime.timedelta(days=1)).day))


def months_completed(start, on):
    """Full months of service between start and on."""
    if not start or on <= start:
        return 0
    months = (on.year - start.year) * 12 + on.month - start.month
    return months - 1 if add_months(start, months) > on else months


def accrual_start(hired, opening_date, today):
    """Where counting starts: the balance entered by HR, else the hiring date, but never further back than the
    two years that may be carried over (art. 240)."""
    if opening_date:
        return opening_date
    if not hired:
        return None
    return max(hired, datetime.date(today.year - 1, 1, 1))


def accrued(start, on, annual_days):
    """Days earned from start to on; annual_days(date) is the yearly entitlement on that date."""
    total = 0.0
    for index in range(1, months_completed(start, on) + 1):
        total += float(annual_days(add_months(start, index))) / 12
    return round(total, 2)
