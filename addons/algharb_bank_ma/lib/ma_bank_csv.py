"""Reads the CSV statements that Moroccan banks let you download from online banking.

There is no common format: each bank (and each export screen) has its own columns, separator,
date and number formats. The reader finds the header row by its words (French, English or Arabic),
then accepts either one signed amount column or separate debit and credit columns.
"""

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation


class BankCsvError(ValueError):
    """The file cannot be read as a statement. `code` is a stable key for the frontend."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class StatementRow:
    date: date
    label: str
    amount: Decimal  # positive = money in, negative = money out
    ref: str = ""


# Header words, compared without accents and case. The first column that matches wins.
COLUMNS = {
    "date": ("date operation", "date d'operation", "date", "date comptable", "تاريخ العملية", "التاريخ", "تاريخ"),
    "label": ("libelle", "libelle operation", "label", "description", "designation", "operation", "details", "البيان", "الوصف", "العملية"),
    "debit": ("debit", "montant debit", "debit (mad)", "sorties", "withdrawal", "مدين", "سحب"),
    "credit": ("credit", "montant credit", "credit (mad)", "entrees", "deposit", "دائن", "إيداع", "ايداع"),
    "amount": ("montant", "amount", "montant (mad)", "المبلغ"),
    "ref": ("reference", "ref", "ref.", "numero", "n° operation", "المرجع"),
}
# "Date valeur" is never the operation date.
IGNORED = ("date valeur", "date de valeur", "value date", "تاريخ القيمة")

DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%d/%m/%y", "%d-%m-%y", "%Y/%m/%d")
_ACCENTS = str.maketrans("éèêëàâäîïôöûüç", "eeeeaaaiioouuc")


def _norm(text):
    return re.sub(r"\s+", " ", (text or "").strip().lower().translate(_ACCENTS)).strip(" :")


def _decode(content):
    if isinstance(content, str):
        return content
    for encoding in ("utf-8-sig", "cp1256", "cp1252"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise BankCsvError("encoding", "The file encoding is not supported.")


def parse_amount(text):
    """'1 234,56' / '1.234,56' / '1,234.56' / '-250' / '(250,00)' / '250,00 DH' -> Decimal, or None if blank."""
    raw = (text or "").strip()
    if not raw:
        return None
    negative = raw.startswith("(") and raw.endswith(")") or raw.startswith("-") or raw.endswith("-")
    digits = re.sub(r"[^\d,.]", "", raw)
    if not digits:
        return None
    if "," in digits and "." in digits:
        # The separator written last is the decimal one.
        if digits.rfind(",") > digits.rfind("."):
            digits = digits.replace(".", "").replace(",", ".")
        else:
            digits = digits.replace(",", "")
    else:
        sep = "," if "," in digits else "." if "." in digits else ""
        if sep:
            head, _, tail = digits.rpartition(sep)
            # The dirham has 2 decimals: a single separator followed by 1 or 2 digits is decimal,
            # anything else ("1.250", "1,250,000") groups thousands.
            if digits.count(sep) == 1 and len(tail) in (1, 2):
                digits = f"{head}.{tail}"
            else:
                digits = digits.replace(sep, "")
    try:
        value = Decimal(digits)
    except InvalidOperation:
        raise BankCsvError("amount", f"Unreadable amount: {raw}") from None
    return -value if negative else value


def parse_date(text):
    raw = (text or "").strip().split(" ")[0]
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def _columns(header):
    names = [_norm(h) for h in header]
    found = {}
    for key, words in COLUMNS.items():
        for word in words:
            for i, name in enumerate(names):
                if i in found.values() or name in IGNORED:
                    continue
                if name == word or name.startswith(word + " ") or name.startswith(word + "("):
                    found[key] = i
                    break
            if key in found:
                break
    if "date" not in found or "label" not in found or not ("amount" in found or "debit" in found or "credit" in found):
        return None
    return found


def parse(content):
    """Rows of a bank CSV export, in file order. Lines that are not operations (totals, balances) are skipped."""
    text = _decode(content)
    sample = text[:4096]
    try:
        delimiter = csv.Sniffer().sniff(sample, delimiters=";,\t|").delimiter
    except csv.Error:
        delimiter = ";"
    rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
    cols = None
    start = 0
    for i, line in enumerate(rows[:30]):
        cols = _columns(line)
        if cols:
            start = i + 1
            break
    if not cols:
        raise BankCsvError("header", "No header row with a date, a label and an amount was found.")

    def cell(line, key):
        i = cols.get(key)
        return line[i] if i is not None and i < len(line) else ""

    result = []
    for line in rows[start:]:
        when = parse_date(cell(line, "date"))
        if not when:
            continue  # opening/closing balance, totals, blank lines
        label = " ".join(cell(line, "label").split())
        if "amount" in cols:
            amount = parse_amount(cell(line, "amount"))
        else:
            debit = parse_amount(cell(line, "debit")) or Decimal(0)
            credit = parse_amount(cell(line, "credit")) or Decimal(0)
            amount = abs(credit) - abs(debit) if (debit or credit) else None
        if amount is None or amount == 0:
            continue
        result.append(StatementRow(when, label or "/", amount, " ".join(cell(line, "ref").split())))
    if not result:
        raise BankCsvError("empty", "The file has no operation.")
    return result


def import_keys(journal_id, rows):
    """A stable key per row, so importing the same file (or an overlapping one) twice adds nothing.
    Identical operations on the same day are told apart by their order of appearance."""
    seen = {}
    keys = []
    for row in rows:
        base = f"{journal_id}|{row.date.isoformat()}|{row.amount:.2f}|{_norm(row.label)}|{row.ref}"
        seen[base] = seen.get(base, 0) + 1
        keys.append(hashlib.sha1(f"{base}|{seen[base]}".encode()).hexdigest())
    return keys
