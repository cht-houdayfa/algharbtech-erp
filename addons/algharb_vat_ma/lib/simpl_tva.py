"""Moroccan VAT return and SIMPL-TVA "relevé des déductions" (EDI), without Odoo.

The relevé lists, for the period, every purchase invoice whose VAT is deducted
(the right to deduct arises when the invoice is paid, CGI art. 101). The DGI
accepts it as an XML file, zipped, uploaded in SIMPL-TVA over a draft return of
the same period.

XML layout from the DGI EDI specification (DeclarationReleveDeduction) and its
later versions, where <prorata> sits between <tx> and <mp>. To check against the
current DGI annex before production.
"""
import io
import zipfile
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from xml.etree import ElementTree as ET

REGIME_CODES = {"cash": "1", "accrual": "2"}  # encaissement, débit
PAYMENT_MODES = {
    "cash": "1",  # espèces
    "check": "2",  # chèque
    "direct_debit": "3",  # prélèvement
    "transfer": "4",  # virement
    "bill": "5",  # effet
    "compensation": "6",
    "other": "7",
}
CENT = Decimal("0.01")


class SimplTvaError(ValueError):
    pass


def _d(value) -> Decimal:
    return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass
class Deduction:
    number: str  # supplier invoice number
    description: str
    untaxed: Decimal
    tax: Decimal
    rate: Decimal
    supplier_if: str
    supplier_name: str
    supplier_ice: str
    payment_mode: str  # key of PAYMENT_MODES
    payment_date: date
    invoice_date: date
    prorata: int = 100

    @property
    def total(self) -> Decimal:
        return _d(self.untaxed) + _d(self.tax)


def period_bounds(year: int, period: int, quarterly: bool):
    if quarterly:
        if not 1 <= period <= 4:
            raise SimplTvaError("A quarter is between 1 and 4")
        first = 3 * (period - 1) + 1
        last = first + 2
    else:
        if not 1 <= period <= 12:
            raise SimplTvaError("A month is between 1 and 12")
        first = last = period
    end = date(year + (last == 12), last % 12 + 1, 1)
    return date(year, first, 1), end - timedelta(days=1)


def vat_balance(collected, deductible, prorata=100, previous_credit=0):
    """Return (vat_due, credit_carried_forward).

    deductible is the VAT on paid purchases; only `prorata` percent of it can be
    deducted by a partially liable company.
    """
    collected, previous_credit = _d(collected), _d(previous_credit)
    allowed = _d(Decimal(str(deductible)) * Decimal(prorata) / 100)
    balance = collected - allowed - previous_credit
    return (balance, Decimal("0.00")) if balance >= 0 else (Decimal("0.00"), -balance)


def releve_xml(fiscal_id: str, year: int, period: int, regime: str, rows) -> bytes:
    if not fiscal_id:
        raise SimplTvaError("The company tax identifier (IF) is missing")
    if regime not in REGIME_CODES:
        raise SimplTvaError(f"Unknown regime {regime}")
    root = ET.Element("DeclarationReleveDeduction")
    for tag, value in (("identifiantFiscal", fiscal_id), ("annee", year), ("periode", period),
                       ("regime", REGIME_CODES[regime])):
        ET.SubElement(root, tag).text = str(value)
    releve = ET.SubElement(root, "releveDeductions")
    for order, row in enumerate(rows, 1):
        if row.payment_mode not in PAYMENT_MODES:
            raise SimplTvaError(f"Unknown payment mode {row.payment_mode}")
        if not 0 <= row.prorata <= 100:
            raise SimplTvaError("The prorata is between 0 and 100")
        rd = ET.SubElement(releve, "rd")
        ET.SubElement(rd, "ord").text = str(order)
        ET.SubElement(rd, "num").text = row.number
        ET.SubElement(rd, "des").text = row.description
        ET.SubElement(rd, "mht").text = f"{_d(row.untaxed):.2f}"
        ET.SubElement(rd, "tva").text = f"{_d(row.tax):.2f}"
        ET.SubElement(rd, "ttc").text = f"{row.total:.2f}"
        ref = ET.SubElement(rd, "refF")
        ET.SubElement(ref, "if").text = row.supplier_if or ""
        ET.SubElement(ref, "nom").text = row.supplier_name
        ET.SubElement(ref, "ice").text = row.supplier_ice or ""
        ET.SubElement(rd, "tx").text = f"{_d(row.rate):.2f}"
        ET.SubElement(rd, "prorata").text = str(int(row.prorata))
        mp = ET.SubElement(rd, "mp")
        ET.SubElement(mp, "id").text = PAYMENT_MODES[row.payment_mode]
        ET.SubElement(rd, "dpai").text = row.payment_date.isoformat()
        ET.SubElement(rd, "dfac").text = row.invoice_date.isoformat()
    ET.indent(root)
    return ET.tostring(root, encoding="UTF-8", xml_declaration=True)


def zip_file(name: str, content: bytes) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, content)
    return buffer.getvalue()


def filing_deadline(period_end: date) -> date:
    """Last day to file and pay: the end of the month after the period (CGI art. 110)."""
    first_next = date(period_end.year + (period_end.month == 12), period_end.month % 12 + 1, 1)
    after = date(first_next.year + (first_next.month == 12), first_next.month % 12 + 1, 1)
    return after - timedelta(days=1)


def previous_period(today: date, quarterly: bool):
    """(year, period) of the last complete month or quarter before `today`: the one to declare now."""
    if quarterly:
        quarter = (today.month - 1) // 3 + 1
        return (today.year - 1, 4) if quarter == 1 else (today.year, quarter - 1)
    return (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
