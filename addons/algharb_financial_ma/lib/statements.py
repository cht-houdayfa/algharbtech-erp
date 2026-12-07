"""Moroccan financial statements (états de synthèse, modèle normal), without Odoo.

The Bilan and the CPC are built from account balances (debit - credit) keyed by
account code, following the PCGM classes:

- Bilan: classes 1 to 5, balances cumulated up to the closing date. Profits and
  losses of earlier years that were never closed go to "Report à nouveau"; the
  current year's result is computed from classes 6 and 7.
- CPC: classes 6 and 7 over the fiscal year.

A line is (key, label, prefixes, sign). Its amount is the sum of the balances of
the accounts whose code starts with one of the prefixes, times sign (+1 for
debit-natured lines, -1 for credit-natured ones). Totals are lists of line keys.
"""
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def _d(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Line:
    key: str
    label: str  # English source; translated by the Odoo module
    prefixes: tuple = ()
    sign: int = 1
    contra: tuple = ()  # amortisation/depreciation accounts (Bilan actif only)
    total_of: tuple = ()  # keys summed for a total line
    level: int = 1  # 0 = section title, 1 = line, 2 = total


# ----------------------------------------------------------------- Bilan actif
ASSETS = (
    Line("A_NV", "Fixed assets in non-values", ("21",), contra=("281",)),
    Line("A_INC", "Intangible fixed assets", ("22",), contra=("282", "292")),
    Line("A_COR", "Tangible fixed assets", ("23",), contra=("283", "293")),
    Line("A_FIN", "Financial fixed assets", ("24", "25"), contra=("294", "295")),
    Line("A_ECA_I", "Currency translation adjustments (fixed assets)", ("27",)),
    Line("A_TOTAL_I", "Total I - Fixed assets", total_of=("A_NV", "A_INC", "A_COR", "A_FIN", "A_ECA_I"), level=2),
    Line("A_STK", "Inventories", ("31",), contra=("391",)),
    Line("A_CRE", "Current asset receivables", ("34",), contra=("394",)),
    Line("A_TVP", "Marketable securities", ("35",), contra=("395",)),
    Line("A_ECA_C", "Currency translation adjustments (current assets)", ("37",)),
    Line("A_TOTAL_II", "Total II - Current assets", total_of=("A_STK", "A_CRE", "A_TVP", "A_ECA_C"), level=2),
    Line("A_TRE", "Cash and cash equivalents", ("51",), contra=("59",)),
    Line("A_TOTAL_III", "Total III - Cash assets", total_of=("A_TRE",), level=2),
    Line("A_TOTAL", "Total assets", total_of=("A_TOTAL_I", "A_TOTAL_II", "A_TOTAL_III"), level=2),
)

# ---------------------------------------------------------------- Bilan passif
LIABILITIES = (
    Line("P_CAP", "Share capital (less uncalled capital)", ("111",), sign=-1),
    Line("P_PRI", "Share premiums", ("112",), sign=-1),
    Line("P_REE", "Revaluation surplus", ("113",), sign=-1),
    Line("P_RES", "Legal and other reserves", ("114", "115"), sign=-1),
    Line("P_RAN", "Retained earnings", ("116",), sign=-1),
    Line("P_RIA", "Results pending appropriation", ("118",), sign=-1),
    Line("P_RNE", "Net result for the year", ("119",), sign=-1),
    Line("P_CP", "Total equity", total_of=("P_CAP", "P_PRI", "P_REE", "P_RES", "P_RAN", "P_RIA", "P_RNE"), level=2),
    Line("P_CPA", "Quasi-equity", ("13",), sign=-1),
    Line("P_DF", "Long-term borrowings", ("14", "16"), sign=-1),
    Line("P_PDR", "Long-term provisions", ("15",), sign=-1),
    Line("P_ECP_I", "Currency translation adjustments (long-term)", ("17",), sign=-1),
    Line("P_TOTAL_I", "Total I - Permanent financing", total_of=("P_CP", "P_CPA", "P_DF", "P_PDR", "P_ECP_I"), level=2),
    Line("P_DPC", "Current liabilities", ("44",), sign=-1),
    Line("P_APR", "Other provisions for risks and charges", ("45",), sign=-1),
    Line("P_ECP_C", "Currency translation adjustments (current)", ("47",), sign=-1),
    Line("P_TOTAL_II", "Total II - Current liabilities", total_of=("P_DPC", "P_APR", "P_ECP_C"), level=2),
    Line("P_TRE", "Bank overdrafts and short-term credit", ("55",), sign=-1),
    Line("P_TOTAL_III", "Total III - Cash liabilities", total_of=("P_TRE",), level=2),
    Line("P_TOTAL", "Total liabilities and equity", total_of=("P_TOTAL_I", "P_TOTAL_II", "P_TOTAL_III"), level=2),
)

# ------------------------------------------------------------------------- CPC
INCOME_STATEMENT = (
    Line("C_711", "Sales of goods (as is)", ("711",), sign=-1),
    Line("C_712", "Sales of produced goods and services", ("712",), sign=-1),
    Line("C_713", "Change in inventories of products", ("713",), sign=-1),
    Line("C_714", "Fixed assets produced by the company", ("714",), sign=-1),
    Line("C_716", "Operating subsidies", ("716",), sign=-1),
    Line("C_718", "Other operating income", ("718",), sign=-1),
    Line("C_719", "Operating write-backs and expense transfers", ("719",), sign=-1),
    Line("C_I", "I - Operating income", total_of=("C_711", "C_712", "C_713", "C_714", "C_716", "C_718", "C_719"), level=2),
    Line("C_611", "Cost of goods sold", ("611",)),
    Line("C_612", "Materials and supplies consumed", ("612",)),
    Line("C_613", "Other external expenses", ("613", "614")),
    Line("C_616", "Taxes and duties", ("616",)),
    Line("C_617", "Personnel expenses", ("617",)),
    Line("C_618", "Other operating expenses", ("618",)),
    Line("C_619", "Operating depreciation and provisions", ("619",)),
    Line("C_II", "II - Operating expenses", total_of=("C_611", "C_612", "C_613", "C_616", "C_617", "C_618", "C_619"), level=2),
    Line("C_III", "III - Operating result (I - II)", total_of=("C_I", "-C_II"), level=2),
    Line("C_73", "IV - Financial income", ("73",), sign=-1, level=2),
    Line("C_63", "V - Financial expenses", ("63",), level=2),
    Line("C_VI", "VI - Financial result (IV - V)", total_of=("C_73", "-C_63"), level=2),
    Line("C_VII", "VII - Current result (III + VI)", total_of=("C_III", "C_VI"), level=2),
    Line("C_75", "VIII - Non-current income", ("75",), sign=-1, level=2),
    Line("C_65", "IX - Non-current expenses", ("65",), level=2),
    Line("C_X", "X - Non-current result (VIII - IX)", total_of=("C_75", "-C_65"), level=2),
    Line("C_XI", "XI - Result before tax (VII + X)", total_of=("C_VII", "C_X"), level=2),
    Line("C_67", "XII - Income tax", ("67",), level=2),
    Line("C_XIII", "XIII - Net result (XI - XII)", total_of=("C_XI", "-C_67"), level=2),
)


def _sum(balances: dict, prefixes) -> Decimal:
    total = Decimal("0")
    for code, balance in balances.items():
        if any(code.startswith(p) for p in prefixes):
            total += Decimal(str(balance))
    return total


def _totals(lines, values):
    for line in lines:
        if line.total_of:
            amount = Decimal("0")
            for key in line.total_of:
                negative = key.startswith("-")
                amount += -values[key.lstrip("-")] if negative else values[key]
            values[line.key] = amount


@dataclass
class Statement:
    assets: dict = field(default_factory=dict)  # key -> (gross, amortisation, net)
    liabilities: dict = field(default_factory=dict)  # key -> amount
    income: dict = field(default_factory=dict)  # key -> amount

    @property
    def balanced(self) -> bool:
        return self.assets["A_TOTAL"][2] == self.liabilities["P_TOTAL"]


def income_statement(period_balances: dict) -> dict:
    values = {}
    for line in INCOME_STATEMENT:
        if line.prefixes:
            values[line.key] = _d(_sum(period_balances, line.prefixes) * line.sign)
    _totals(INCOME_STATEMENT, values)
    return values


MAPPED = tuple(sorted({p for ln in ASSETS + LIABILITIES + INCOME_STATEMENT for p in ln.prefixes + ln.contra}))


def unmapped(balances: dict) -> dict:
    """Accounts with a balance that no line of the statements picks up."""
    return {
        code: _d(balance)
        for code, balance in balances.items()
        if _d(balance) and not code.startswith(MAPPED)
    }


def _reclassify_cash(balances: dict) -> dict:
    """Cash accounts (51) are netted by 4-digit account (e.g. 5141 banks, with
    Odoo's outstanding receipts and payments under it). A net credit balance is
    a bank overdraft: the Bilan shows it on the liabilities side (55)."""
    groups = {}
    for code, balance in balances.items():
        if code.startswith("51"):
            groups[code[:4]] = groups.get(code[:4], Decimal("0")) + Decimal(str(balance))
    out = {}
    for code, balance in balances.items():
        if code.startswith("51") and groups[code[:4]] < 0:
            code = "55" + code
        out[code] = out.get(code, Decimal("0")) + Decimal(str(balance))
    return out


def build(cumulated_balances: dict, year_balances: dict) -> Statement:
    """cumulated_balances: every account up to the closing date (all years).
    year_balances: classes 6 and 7 for the fiscal year only."""
    cumulated_balances = _reclassify_cash(cumulated_balances)
    income = income_statement(year_balances)
    result = income["C_XIII"]

    # Profits and losses of the year go to "Net result"; those of earlier,
    # unclosed years to "Retained earnings".
    pl_all = -_sum(cumulated_balances, ("6", "7"))
    earlier = _d(pl_all - result)

    assets = {}
    gross_net = {}
    for line in ASSETS:
        if line.prefixes:
            gross = _d(_sum(cumulated_balances, line.prefixes))
            amort = _d(-_sum(cumulated_balances, line.contra)) if line.contra else Decimal("0.00")
            gross_net[line.key] = gross - amort
            assets[line.key] = (gross, amort, gross - amort)
    _totals(ASSETS, gross_net)
    for line in ASSETS:
        if line.total_of:
            assets[line.key] = (None, None, gross_net[line.key])

    liabilities = {}
    for line in LIABILITIES:
        if line.prefixes:
            liabilities[line.key] = _d(_sum(cumulated_balances, line.prefixes) * line.sign)
    liabilities["P_RAN"] += earlier
    liabilities["P_RNE"] += result
    _totals(LIABILITIES, liabilities)
    return Statement(assets, liabilities, income)
