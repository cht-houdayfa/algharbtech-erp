"""CNSS e-BDS files (Damancom), without Odoo.

The CNSS sends a "préétabli" (AFFEBDS_<affiliate>_<period>.txt) listing the
insured employees it knows (records A00, A01, A02..., A03). The employer answers
with a declaration (DS_<affiliate>_<MMYYYY>.txt): B00, B01, one B02 per A02 in
the same order, B03, the new employees as B04 (one blank B04 when there are
none), B05 and B06.

Every record is 260 characters. Numbers are zero-padded on the left, text is
space-padded on the right, and amounts are written in centimes.

Layout reconstructed from the CNSS e-BDS specification (v2) as used by
existing payroll software. To check against a real Damancom upload before
production.
"""
import unicodedata
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

RECORD_LENGTH = 260
ENCODING = "latin-1"
EOL = "\r\n"
MAX_DAYS = 26
CNSS_CEILING_CENTIMES = 600000  # 6 000 MAD per month


class EbdsError(ValueError):
    pass


def num(value, width: int) -> str:
    value = int(value)
    if value < 0:
        raise EbdsError(f"Negative value {value}")
    text = str(value).zfill(width)
    if len(text) > width:
        raise EbdsError(f"{value} does not fit in {width} digits")
    return text


def alpha(value, width: int) -> str:
    """Upper-case ASCII text, padded or cut to width (CNSS accepts no accents)."""
    text = unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode()
    return " ".join(text.upper().split())[:width].ljust(width)


def centimes(amount) -> int:
    return int((Decimal(str(amount)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _record(text: str) -> str:
    if len(text) != RECORD_LENGTH:
        raise EbdsError(f"Record {text[:3]} is {len(text)} characters, not {RECORD_LENGTH}")
    return text


@dataclass
class InsuredA02:
    """An employee listed by the CNSS in the préétabli."""
    raw: str

    @property
    def number(self) -> str:
        return self.raw[16:25]

    @property
    def name(self) -> str:
        return self.raw[25:85].strip()

    @property
    def children(self) -> int:
        return int(self.raw[85:87] or 0)


@dataclass
class Preetabli:
    a00: str
    a01: str
    a02: list
    a03: str

    @property
    def affiliate(self) -> str:
        return self.a01[3:10]

    @property
    def period(self) -> str:
        """AAAAMM"""
        return self.a01[10:16]

    @property
    def company_name(self) -> str:
        return self.a01[16:56].strip()


def parse_preetabli(content: bytes) -> Preetabli:
    lines = [l.rstrip("\r") for l in content.decode(ENCODING).split("\n") if l.strip("\r ")]
    by_type = {}
    for i, line in enumerate(lines, 1):
        if len(line) != RECORD_LENGTH:
            raise EbdsError(f"Line {i} is {len(line)} characters, not {RECORD_LENGTH}")
        by_type.setdefault(line[:3], []).append(line)
    for kind in ("A00", "A01", "A03"):
        if len(by_type.get(kind, [])) != 1:
            raise EbdsError(f"The file must contain exactly one {kind} record")
    if set(by_type) - {"A00", "A01", "A02", "A03"}:
        raise EbdsError("This is not a CNSS préétabli file (unexpected record types)")
    return Preetabli(
        a00=by_type["A00"][0],
        a01=by_type["A01"][0],
        a02=[InsuredA02(r) for r in by_type.get("A02", [])],
        a03=by_type["A03"][0],
    )


@dataclass
class Line:
    """One employee's month: days worked and real gross, in MAD."""
    number: str = ""  # CNSS number, 9 digits ("" for an entrant not yet registered)
    days: int = 0
    gross: Decimal = Decimal("0")
    name: str = ""  # entrants only (B02 keeps the name the CNSS sent)
    cin: str = ""  # entrants only

    def amounts(self):
        if not 0 <= self.days <= MAX_DAYS:
            raise EbdsError(f"Days declared must be between 0 and {MAX_DAYS} ({self.number or self.name})")
        real = centimes(self.gross)
        return real, min(real, CNSS_CEILING_CENTIMES)


@dataclass
class _Totals:
    count: int = 0
    numbers: int = 0
    days: int = 0
    real: int = 0
    capped: int = 0
    ctr: int = 0

    def add(self, number, days, real, capped, ctr):
        self.count += 1
        self.numbers += number
        self.days += days
        self.real += real
        self.capped += capped
        self.ctr += ctr


@dataclass
class Declaration:
    filename: str
    content: bytes
    existing: _Totals = field(default_factory=_Totals)
    entrants: _Totals = field(default_factory=_Totals)


def build_declaration(pre: Preetabli, lines_by_number: dict, entrants: list) -> Declaration:
    """Build the DS file.

    lines_by_number: {cnss_number: Line} for the employees of the préétabli; an
    A02 employee without a line is declared with 0 days and 0 salary.
    entrants: [Line] for employees the préétabli does not list.
    """
    head = lambda kind: kind + pre.affiliate + pre.period  # noqa: E731
    records = [_record("B" + pre.a00[1:]), _record("B" + pre.a01[1:])]

    existing = _Totals()
    af_reverse = 0
    for insured in pre.a02:
        line = lines_by_number.get(insured.number, Line(number=insured.number))
        real, capped = line.amounts()
        number = int(insured.number or 0)
        ctr = number + af_reverse + line.days + real + capped
        existing.add(number, line.days, real, capped, ctr)
        records.append(_record(
            "B02" + insured.raw[3:105]
            + num(af_reverse, 6) + num(line.days, 2) + num(real, 13) + num(capped, 9)
            + "  " + num(ctr, 19) + " " * 104
        ))
    records.append(_record(
        "B03" + pre.a03[3:79]
        + num(af_reverse, 12) + num(existing.days, 6) + num(existing.real, 15)
        + num(existing.capped, 13) + num(existing.ctr, 19) + " " * 116
    ))

    totals = _Totals()
    for line in entrants:
        real, capped = line.amounts()
        number = int(line.number or 0)
        ctr = number + line.days + real + capped
        totals.add(number, line.days, real, capped, ctr)
        records.append(_record(
            head("B04") + (num(number, 9) if number else " " * 9) + alpha(line.name, 60)
            + alpha(line.cin, 8) + num(line.days, 2) + num(real, 13) + num(capped, 9)
            + num(ctr, 19) + " " * 124
        ))
    if not entrants:
        records.append(_record(
            head("B04") + " " * 77 + "00" + "0" * 41 + " " * 124
        ))

    def recap(kind, count, numbers, t):
        return _record(
            head(kind) + num(count, 6) + num(numbers, 15) + num(t.days, 6) + num(t.real, 15)
            + num(t.capped, 13) + num(t.ctr, 19) + " " * 170
        )

    records.append(recap("B05", totals.count, totals.numbers, totals))
    a03_numbers = int(pre.a03[64:79] or 0)
    overall = _Totals(
        days=existing.days + totals.days,
        real=existing.real + totals.real,
        capped=existing.capped + totals.capped,
        ctr=existing.ctr + totals.ctr,
    )
    records.append(recap("B06", len(pre.a02) + totals.count, a03_numbers + totals.numbers, overall))

    period = pre.period[4:6] + pre.period[0:4]
    content = "".join(r + EOL for r in records).encode(ENCODING)
    return Declaration(f"DS_{pre.affiliate}_{period}.txt", content, existing, totals)
