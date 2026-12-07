"""Moroccan corporate income tax (IS) for fiscal years from 2026, without Odoo.

Figures from secondary sources (PwC Tax Summaries reviewed 30 April 2026, and
Moroccan professional guides on the 2026 Finance Law); to be checked against
the CGI 2026 by an accountant before production use.

- IS: one proportional rate on the whole taxable profit (not brackets):
  20 % below 100 MAD million, 35 % from 100 MAD million; 40 % for credit
  institutions, Bank Al-Maghrib, CDG, insurance and reinsurance companies.
- Cotisation minimale: 0.25 % (0.15 % for some regulated products) of the
  turnover, ancillary and financial income and subsidies, at least 3,000 MAD;
  not due during the first 36 months of activity. The company pays the higher
  of IS and cotisation minimale.
- Contribution sociale de solidarité (2026-2028): one rate on the whole net
  taxable profit, from 1 MAD million: 1.5 %, 2.5 % from 5 M, 3.5 % from 10 M,
  5 % from 40 M. Not deductible.
- Instalments: four of 25 % of the previous year's tax, at the end of the 3rd,
  6th, 9th and 12th month of the fiscal year; the balance within three months
  after the year end.
"""
import calendar
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
IS_THRESHOLD = Decimal("100000000")
IS_RATES = {"standard": (Decimal("0.20"), Decimal("0.35")), "financial": (Decimal("0.40"), Decimal("0.40"))}
CM_RATES = {"standard": Decimal("0.0025"), "reduced": Decimal("0.0015")}
CM_FLOOR = Decimal("3000")
CSS_BRACKETS = (  # (from profit, rate), checked from the highest
    (Decimal("40000000"), Decimal("0.05")),
    (Decimal("10000000"), Decimal("0.035")),
    (Decimal("5000000"), Decimal("0.025")),
    (Decimal("1000000"), Decimal("0.015")),
)
# PCGM accounts in the cotisation minimale base: sales (711, 712), operating
# subsidies (716), other operating income (718) and financial income (73).
CM_BASE_PREFIXES = ("711", "712", "716", "718", "73")


class CorporateTaxError(ValueError):
    pass


def _d(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(CENT, rounding=ROUND_HALF_UP)


def is_rate(taxable_profit, category="standard") -> Decimal:
    try:
        low, high = IS_RATES[category]
    except KeyError:
        raise CorporateTaxError(f"Unknown IS category: {category}") from None
    return high if Decimal(str(taxable_profit)) >= IS_THRESHOLD else low


def cm_base(income_balances: dict) -> Decimal:
    """Cotisation minimale base from class 7 balances (debit - credit, by code)."""
    total = sum(
        (Decimal(str(b)) for code, b in income_balances.items() if code.startswith(CM_BASE_PREFIXES)),
        Decimal("0"),
    )
    return _d(-total)


def cotisation_minimale(base, reduced=False, exempt=False) -> Decimal:
    if exempt:
        return Decimal("0.00")
    rate = CM_RATES["reduced" if reduced else "standard"]
    return max(_d(Decimal(str(base)) * rate), CM_FLOOR)


def css_rate(taxable_profit) -> Decimal:
    profit = Decimal(str(taxable_profit))
    for floor, rate in CSS_BRACKETS:
        if profit >= floor:
            return rate
    return Decimal("0")


@dataclass(frozen=True)
class Liquidation:
    taxable_profit: Decimal  # after adjustments and carried-forward losses, >= 0
    tax_loss: Decimal  # fiscal loss of the year (>= 0)
    is_amount: Decimal
    cm_amount: Decimal
    tax_due: Decimal  # max(IS, CM)
    cm_applies: bool
    css_amount: Decimal
    instalments_paid: Decimal
    balance: Decimal  # tax_due - instalments_paid; negative = credit
    total_to_pay: Decimal  # max(balance, 0) + CSS


def liquidate(accounting_result, reintegrations, deductions, cm_base_amount, *, losses_carried=0,
              category="standard", cm_reduced=False, cm_exempt=False, instalments_paid=0) -> Liquidation:
    fiscal = _d(accounting_result) + _d(reintegrations) - _d(deductions)
    if fiscal < 0:
        taxable, loss = Decimal("0.00"), -fiscal
    else:
        taxable, loss = max(fiscal - _d(losses_carried), Decimal("0.00")), Decimal("0.00")
    is_amount = _d(taxable * is_rate(taxable, category))
    cm = cotisation_minimale(cm_base_amount, cm_reduced, cm_exempt)
    cm_applies = cm > is_amount
    due = cm if cm_applies else is_amount
    css = _d(taxable * css_rate(taxable))
    paid = _d(instalments_paid)
    balance = due - paid
    return Liquidation(taxable, loss, is_amount, cm, due, cm_applies, css, paid, balance,
                       max(balance, Decimal("0.00")) + css)


def _month_end(year, month):
    return date(year, month, calendar.monthrange(year, month)[1])


def instalments(reference_tax, fiscal_year_start: date):
    """[(due date, amount)] of the four instalments of the fiscal year starting
    on fiscal_year_start, each 25 % of the reference (previous year's) tax. The
    last instalment absorbs the rounding."""
    reference = _d(reference_tax)
    quarter = _d(reference / 4)
    out = []
    for i, months in enumerate((3, 6, 9, 12)):
        index = fiscal_year_start.month - 1 + months - 1
        due = _month_end(fiscal_year_start.year + index // 12, index % 12 + 1)
        out.append((due, quarter if i < 3 else reference - 3 * quarter))
    return out
