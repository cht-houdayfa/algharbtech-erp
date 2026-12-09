"""Moroccan depreciation schedules (CGI art. 10), without Odoo.

- Depreciation runs from the first day of the month of acquisition (or of first use), by whole months.
- Straight-line: the net value left is spread evenly over the months left.
- Declining balance (dégressif), for equipment of 3 years or more: straight-line rate x 1.5 (3-4 years),
  2 (5-6 years) or 3 (over 6 years), on the net value; it switches to straight-line once straight-line
  over the remaining months gives more.
- One line per fiscal year, prorated by months in the first year and in the year of disposal.
- Passenger cars: the depreciation above the capped value (TTC) is not deductible for corporate tax.
"""
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


class DepreciationError(ValueError):
    pass


@dataclass(frozen=True)
class Period:
    date: date
    months: int
    amount: Decimal
    cumulative: Decimal
    net: Decimal


def coefficient(years):
    """Declining-balance coefficient for a useful life in years, or None when the method is not allowed."""
    if years < 3:
        return None
    if years <= 4:
        return Decimal("1.5")
    if years <= 6:
        return Decimal("2")
    return Decimal("3")


def _month_index(d):
    return d.year * 12 + d.month - 1


def _last_day(year, month):
    if month == 12:
        return date(year, 12, 31)
    return date.fromordinal(date(year, month + 1, 1).toordinal() - 1)


def fiscal_year_end(d, fy_end_month=12, fy_end_day=31):
    """The end of the fiscal year containing d."""
    day = min(fy_end_day, _last_day(d.year, fy_end_month).day)
    end = date(d.year, fy_end_month, day)
    if d <= end:
        return end
    day = min(fy_end_day, _last_day(d.year + 1, fy_end_month).day)
    return date(d.year + 1, fy_end_month, day)


def _money(value):
    return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)


def schedule(gross, start, years, method="linear", fy_end=(12, 31), opening=None, until=None):
    """Depreciation lines of an asset.

    gross: value to depreciate. start: date of acquisition or first use (its month counts in full).
    opening: (date, amount) when the asset was already depreciated by `amount` up to the end of the month
    of `date` (an asset brought over from earlier books); lines start the month after.
    until: disposal date; the last line ends on it and counts its month in full.
    """
    gross = _money(gross)
    if gross <= 0:
        raise DepreciationError("The value must be greater than zero.")
    if not isinstance(years, int) or years < 1 or years > 100:
        raise DepreciationError("The useful life must be a whole number of years from 1 to 100.")
    coef = None
    if method == "degressive":
        coef = coefficient(years)
        if coef is None:
            raise DepreciationError("Declining balance needs a useful life of 3 years or more.")
    elif method != "linear":
        raise DepreciationError("Unknown depreciation method.")

    total_months = years * 12
    first = _month_index(start)
    cursor = first
    done = Decimal(0)
    if opening:
        opening_date, opening_amount = opening
        done = _money(opening_amount or 0)
        if done < 0 or done > gross:
            raise DepreciationError("The depreciation already booked must be between zero and the value.")
        if opening_date < start:
            raise DepreciationError("The opening date cannot be before the start of depreciation.")
        cursor = _month_index(opening_date) + 1
    elapsed = cursor - first
    remaining = total_months - elapsed
    net = gross - done
    if until is not None:
        if until < start:
            raise DepreciationError("The disposal date cannot be before the start of depreciation.")
        stop = _month_index(until)
    else:
        stop = None
    rate = (coef / years) if coef else None

    lines = []
    while remaining > 0 and net > 0:
        if stop is not None and cursor > stop:
            break
        cursor_date = date(cursor // 12, cursor % 12 + 1, 1)
        end = fiscal_year_end(cursor_date, *fy_end)
        months = min(_month_index(end) - cursor + 1, remaining)
        line_date = end if months == _month_index(end) - cursor + 1 else _last_day(
            (cursor + months - 1) // 12, (cursor + months - 1) % 12 + 1)
        if stop is not None and stop < cursor + months - 1:
            months = stop - cursor + 1
            line_date = until
        elif stop is not None and stop == cursor + months - 1:
            line_date = until
        if months == remaining:
            amount = net
        else:
            amount = net * months / remaining
            if rate is not None:
                amount = max(amount, net * rate * months / 12)
            amount = min(_money(amount), net)
        net -= amount
        done += amount
        lines.append(Period(line_date, months, amount, done, net))
        cursor += months
        remaining -= months
    return lines


def non_deductible(amount, gross, cap):
    """Share of a passenger car's depreciation above the deductible cap (value TTC)."""
    amount, gross, cap = _money(amount), _money(gross), _money(cap or 0)
    if not cap or gross <= cap:
        return Decimal("0.00")
    return _money(amount * (gross - cap) / gross)
