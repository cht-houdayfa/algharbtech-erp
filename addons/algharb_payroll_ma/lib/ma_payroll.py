"""Moteur de calcul de la paie marocaine, sans dépendance à Odoo.

Taux 2026 issus de sources professionnelles (LF 2026) ; IR 2027 et suivants
selon le texte de la loi de finances 2027. A faire valider par un
expert-comptable avant mise en production.
"""
from dataclasses import dataclass
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP, ROUND_UP

D = Decimal
CENT = D("0.01")

CNSS_CEILING = D("6000")
EMPLOYEE_CNSS_RATE = D("0.0448")
EMPLOYEE_AMO_RATE = D("0.0226")
EMPLOYER_CNSS_RATE = D("0.0898")  # prestations sociales, plafonné
EMPLOYER_AMO_RATE = D("0.0411")
EMPLOYER_FAMILY_RATE = D("0.0640")
EMPLOYER_TFP_RATE = D("0.0160")  # taxe de formation professionnelle

FAMILY_MAX_PERSONS = 6


@dataclass(frozen=True)
class IrRules:
    """Règles de l'IR sur salaires d'une année, en montants annuels comme dans la loi."""

    scale: tuple  # barème (CGI art. 73-I) : (plafond de la tranche, taux), None : le surplus
    expenses: tuple  # frais professionnels (art. 59) : (plafond du brut annuel, taux, déduction maximale)
    family: Decimal  # charges de famille (art. 74), par personne


def _scale(*brackets) -> tuple:
    return tuple((None if ceiling is None else D(ceiling), D(rate)) for ceiling, rate in brackets)


_EXPENSES_2027 = ((None, D("0.45"), D("35000")),)
_FAMILY_2027 = D("700")

# Première année d'application -> règles. 2027 à 2030 : barèmes transitoires (CGI art. 247-XXXXVII), puis
# barème permanent de l'art. 73-I, loi de finances 60-26 pour 2027 (BO 7568 bis du 11/12/2026).
IR_RULES = {
    2026: IrRules(
        _scale((40000, "0"), (60000, "0.10"), (80000, "0.20"), (100000, "0.30"), (180000, "0.34"), (None, "0.37")),
        ((D("78000"), D("0.35"), D("30000")), (None, D("0.25"), D("35000"))), D("600"),
    ),
    2027: IrRules(
        _scale((60000, "0"), (80000, "0.10"), (100000, "0.20"), (180000, "0.34"), (None, "0.37")),
        _EXPENSES_2027, _FAMILY_2027,
    ),
    2028: IrRules(
        _scale((60000, "0"), (100000, "0.10"), (200000, "0.25"), (None, "0.37")), _EXPENSES_2027, _FAMILY_2027,
    ),
    2029: IrRules(
        _scale((60000, "0"), (130000, "0.10"), (200000, "0.20"), (None, "0.35")), _EXPENSES_2027, _FAMILY_2027,
    ),
    2030: IrRules(
        _scale((60000, "0"), (150000, "0.10"), (200000, "0.20"), (None, "0.30")), _EXPENSES_2027, _FAMILY_2027,
    ),
    2031: IrRules(
        _scale((60000, "0"), (150000, "0.10"), (500000, "0.20"), (None, "0.30")), _EXPENSES_2027, _FAMILY_2027,
    ),
}


def ir_rules(year: int) -> IrRules:
    """Rules in force for the pay of a year; the oldest known ones before 2026."""
    return IR_RULES[max((start for start in IR_RULES if start <= year), default=min(IR_RULES))]


def _r(x: Decimal) -> Decimal:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Payslip:
    gross: Decimal
    cnss_employee: Decimal
    amo_employee: Decimal
    frais_pro: Decimal
    net_taxable: Decimal
    ir: Decimal
    net: Decimal
    employer_charges: Decimal
    employer_cnss: Decimal = D("0")
    employer_amo: Decimal = D("0")
    employer_family: Decimal = D("0")
    employer_tfp: Decimal = D("0")


def frais_professionnels(gross_taxable: Decimal, year: int) -> Decimal:
    for ceiling, rate, cap in ir_rules(year).expenses:
        if ceiling is None or gross_taxable * 12 <= ceiling:
            return min(gross_taxable * rate, _r(cap / 12))


def ir_monthly(net_taxable: Decimal, year: int, dependents: int = 0) -> Decimal:
    """Tax of a month with the usual quick method: income x rate - amount to deduct."""
    rules = ir_rules(year)
    deduction, previous = D("0"), D("0")  # annual amount to deduct, rate of the bracket below
    floor = D("0")
    for ceiling, rate in rules.scale:
        deduction += floor * (rate - previous)
        if ceiling is None or net_taxable <= _r(ceiling / 12):
            break
        floor, previous = ceiling, rate
    ir = net_taxable * rate - _r(deduction / 12)
    family = _r(rules.family * min(max(dependents, 0), FAMILY_MAX_PERSONS) / 12)
    return max(ir - family, D("0"))


def compute_payslip(gross, dependents: int = 0, social_base=None, deductible=0, *, year: int) -> Payslip:
    """Deductions and employer charges of a month.

    gross: taxable gross for the IR (SBI). social_base: pay subject to CNSS, AMO,
    family allowances and TFP when it differs from gross, e.g. meal vouchers are
    exempt from IR up to 40 MAD a day but from CNSS only up to 30. deductible:
    employee contributions taken off the net taxable income, such as retirement
    (CIMR) and complementary health insurance (CGI art. 59-II). year: the year of
    the pay, which sets the income tax rules.
    """
    gross = D(str(gross))
    social = gross if social_base is None else D(str(social_base))
    capped = min(social, CNSS_CEILING)
    cnss = _r(capped * EMPLOYEE_CNSS_RATE)
    amo = _r(social * EMPLOYEE_AMO_RATE)
    fp = _r(frais_professionnels(gross, year))
    rni = max(gross - fp - cnss - amo - D(str(deductible or 0)), D("0"))
    ir = _r(ir_monthly(rni, year, dependents))
    er_cnss = _r(capped * EMPLOYER_CNSS_RATE)
    er_amo = _r(social * EMPLOYER_AMO_RATE)
    er_family = _r(social * EMPLOYER_FAMILY_RATE)
    er_tfp = _r(social * EMPLOYER_TFP_RATE)
    return Payslip(
        gross=_r(gross),
        cnss_employee=cnss,
        amo_employee=amo,
        frais_pro=fp,
        net_taxable=_r(rni),
        ir=ir,
        net=_r(gross - cnss - amo - ir),
        employer_charges=er_cnss + er_amo + er_family + er_tfp,
        employer_cnss=er_cnss,
        employer_amo=er_amo,
        employer_family=er_family,
        employer_tfp=er_tfp,
    )


# ----------------------------------------------------------- éléments du brut
# Prime d'ancienneté (Code du travail art. 350): (années minimum, taux).
SENIORITY_BANDS = ((25, D("0.25")), (20, D("0.20")), (12, D("0.15")), (5, D("0.10")), (2, D("0.05")))
# Heures supplémentaires (art. 201): majoration selon l'heure et le jour.
OVERTIME_RATES = {"25": D("1.25"), "50": D("1.50"), "100": D("2.00")}
MONTHLY_HOURS = D("191")  # 44 h x 52 / 12, arrondi comme en pratique


def seniority_years(start, on) -> int:
    """Full years of service between start and on (dates)."""
    if not start or on < start:
        return 0
    return on.year - start.year - ((on.month, on.day) < (start.month, start.day))


def seniority_rate(years: int) -> Decimal:
    for minimum, rate in SENIORITY_BANDS:
        if years >= minimum:
            return rate
    return D("0")


@dataclass(frozen=True)
class Gross:
    base: Decimal
    overtime: Decimal
    seniority: Decimal
    bonuses: Decimal
    gross: Decimal  # subject to CNSS, AMO and IR
    hourly_rate: Decimal
    absence: Decimal = D("0")  # unpaid absence withheld from the base salary


def build_gross(base, seniority_rate_value=0, overtime_hours=None, bonuses=0, absence_hours=0) -> Gross:
    """Taxable gross of the month.

    overtime_hours: {"25": h, "50": h, "100": h} for the +25 %, +50 % and +100 %
    majorations. The hourly rate is the base salary / 191 h. The seniority bonus
    applies to the base salary actually paid and the overtime (art. 353), not to
    other bonuses. absence_hours (unpaid leave, unjustified absence, sick leave
    not maintained by the employer) are withheld at the hourly rate.
    """
    base = D(str(base or 0))
    hourly = base / MONTHLY_HOURS
    absence = min(_r(hourly * D(str(absence_hours or 0))), _r(base))
    overtime = D("0")
    for key, hours in (overtime_hours or {}).items():
        overtime += hourly * OVERTIME_RATES[key] * D(str(hours or 0))
    overtime = _r(overtime)
    paid_base = _r(base) - absence
    seniority = _r((paid_base + overtime) * D(str(seniority_rate_value or 0)))
    bonuses = _r(D(str(bonuses or 0)))
    return Gross(_r(base), overtime, seniority, bonuses, paid_base + overtime + seniority + bonuses, _r(hourly),
                 absence)


# ------------------------------------------------- indemnités et retenues
def allowance_split(amount, cap) -> tuple:
    """(exempt, excess) of an allowance under its legal cap; cap None: no cap.

    The excess over the cap is pay like any other and is taxed (and subject to
    contributions when the cap is the CNSS one).
    """
    amount = _r(D(str(amount or 0)))
    if cap is None:
        return amount, D("0.00")
    exempt = min(amount, _r(D(str(cap))))
    return exempt, amount - exempt


def allowance_cap(cap, per_day: bool, days) -> Decimal | None:
    """The cap of the month for a monthly or a per-day allowance."""
    if cap is None:
        return None
    cap = D(str(cap))
    return cap * D(str(days or 0)) if per_day else cap


def contribution(base, rate) -> Decimal:
    """A contribution as a percentage of a base, e.g. CIMR at 6 % of the gross."""
    return _r(D(str(base or 0)) * D(str(rate or 0)))


def installment_due(installment, remaining) -> Decimal:
    """What a salary advance or loan takes from the month: the instalment, never more than what is left."""
    remaining = max(_r(D(str(remaining or 0))), D("0.00"))
    return min(_r(D(str(installment or 0))), remaining)


def loan_ceiling(wage) -> Decimal:
    """The most that loan repayments may take from a month's wage: one tenth (Labour Code art. 386)."""
    return (max(D(str(wage or 0)), D("0")) / 10).quantize(D("0.01"), rounding=ROUND_DOWN)


def monthly_installment(amount, months) -> Decimal:
    """Equal instalments repaying the amount over the months, rounded up: the last one takes what is left."""
    return (D(str(amount or 0)) / max(int(months or 1), 1)).quantize(D("0.01"), rounding=ROUND_UP)


# ------------------------------------------------------------ congés et absences
CNSS_MONTH_DAYS = 26
HOURS_PER_DAY = MONTHLY_HOURS / CNSS_MONTH_DAYS  # 7.35 h, 44 h over 6 days
ANNUAL_LEAVE_PER_MONTH = D("1.5")  # art. 231, 2 days under 18
ANNUAL_LEAVE_PER_MONTH_MINOR = D("2")
ANNUAL_LEAVE_SENIORITY_STEP = D("1.5")  # art. 241: per 5 years of service
ANNUAL_LEAVE_MAX = D("30")


def declared_days(absence_hours, days=CNSS_MONTH_DAYS) -> int:
    """Days declared to the CNSS once the hours not paid are taken out."""
    off = (D(str(absence_hours or 0)) / HOURS_PER_DAY).quantize(D("1"), rounding=ROUND_HALF_UP)
    return max(0, min(days, CNSS_MONTH_DAYS) - int(off))


def annual_leave_days(seniority_years_value: int = 0, minor: bool = False) -> Decimal:
    """Legal paid leave for a full year of service, in working days."""
    monthly = ANNUAL_LEAVE_PER_MONTH_MINOR if minor else ANNUAL_LEAVE_PER_MONTH
    extra = ANNUAL_LEAVE_SENIORITY_STEP * (max(seniority_years_value, 0) // 5)
    return min(monthly * 12 + extra, max(ANNUAL_LEAVE_MAX, monthly * 12))
