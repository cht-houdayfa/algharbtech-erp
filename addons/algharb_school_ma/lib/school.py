"""Pure helpers of the school fees, tested without Odoo."""
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

MASSAR_RE = re.compile(r"^[A-Z][0-9]{9}$")


def normalize_massar(code) -> str:
    """Massar codes are a capital letter and nine digits, e.g. G134567890."""
    return re.sub(r"\s", "", str(code or "")).upper()


def valid_massar(code) -> bool:
    return bool(MASSAR_RE.match(normalize_massar(code)))


def month_start(value: date) -> date:
    return value.replace(day=1)


def school_months(start: date, end: date) -> list:
    """First day of each month of a school year, both ends included."""
    months, current = [], month_start(start)
    while current <= end:
        months.append(current)
        current = date(current.year + (current.month == 12), current.month % 12 + 1, 1)
    return months


def combined_discount(*percents) -> Decimal:
    """Discounts applied one after the other (10 % sibling then 50 % scholarship = 55 %), at most 100 %."""
    remaining = Decimal("1")
    for pct in percents:
        pct = min(max(Decimal(str(pct or 0)), Decimal("0")), Decimal("100"))
        remaining *= Decimal("1") - pct / Decimal("100")
    return ((Decimal("1") - remaining) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def sibling_discounts(children, percent) -> dict:
    """Sibling discount by child key: none for the first child, `percent` for the next ones.

    children: (key, rank) pairs, the lowest rank being the first child (e.g. the earliest enrolled).
    """
    ordered = sorted(children, key=lambda c: c[1])
    return {key: (Decimal("0") if i == 0 else Decimal(str(percent or 0))) for i, (key, _rank) in enumerate(ordered)}


def net_amount(amount, discount_pct) -> Decimal:
    amount = Decimal(str(amount or 0))
    return (amount * (Decimal("1") - Decimal(str(discount_pct or 0)) / Decimal("100"))).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP)


# ---------------------------------------------------------------- grades

def _d(value):
    return Decimal(str(value))


def subject_average(marks):
    """Average of a pupil's marks in a subject (out of 20), marks not entered ignored; None without any."""
    given = [_d(m) for m in marks if m is not None and m is not False and m != ""]
    if not given:
        return None
    return (sum(given) / len(given)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def weighted_average(rows):
    """General average from (subject average, coefficient) pairs; subjects without average are left out."""
    rows = [(_d(avg), _d(coef)) for avg, coef in rows if avg is not None and coef and _d(coef) > 0]
    total = sum(coef for _avg, coef in rows)
    if not total:
        return None
    return (sum(avg * coef for avg, coef in rows) / total).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def ranks(averages):
    """Rank of each key by average, best first, ties share a rank (1, 2, 2, 4); keys without average get None."""
    ordered = sorted((v, k) for k, v in averages.items() if v is not None)
    ordered.reverse()
    result = {k: None for k in averages}
    previous, rank = None, 0
    for position, (value, key) in enumerate(ordered, start=1):
        if value != previous:
            rank, previous = position, value
        result[key] = rank
    return result


MENTIONS = [(16, "excellent"), (14, "very_good"), (12, "good"), (10, "fair")]


def mention(average):
    """Mention of a general average out of 20, as written on Moroccan report cards."""
    if average is None:
        return None
    for floor, key in MENTIONS:
        if _d(average) >= floor:
            return key
    return "insufficient"


def valid_mark(value) -> bool:
    try:
        return 0 <= _d(value) <= 20
    except Exception:  # noqa: BLE001 - any unreadable mark is invalid
        return False


# ---------------------------------------------------------------- end of year

DECISIONS = ("promoted", "repeat", "graduated", "left")


def yearly_average(*term_averages):
    """Average of the year: mean of the terms' general averages that exist; None without any."""
    given = [_d(a) for a in term_averages if a is not None]
    if not given:
        return None
    return (sum(given) / len(given)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def proposed_decision(average, pass_average, has_next_level):
    """Decision the class council starts from: promoted (or graduated after the school's last level) when the
    yearly average reaches the pass mark, else repeat; None without any mark, the director decides."""
    if average is None:
        return None
    if _d(average) >= _d(pass_average if pass_average is not None else 10):
        return "promoted" if has_next_level else "graduated"
    return "repeat"


def class_suffix(name):
    """Section of a class name, kept from one year to the next: CE1-A -> A, 2AC 3 -> 3, CP -> ''."""
    name = (name or "").strip()
    match = re.search(r"[-\s/_.]+([A-Za-z0-9]{1,3})$", name)
    return match.group(1).upper() if match else ""


def pick_class(old_name, classes):
    """Class of the next year proposed to a pupil: same section as last year if it has a free seat, else the
    class with the most free seats; None when every class is full.

    classes: (key, name, free seats) triples, in their display order."""
    open_classes = [c for c in classes if c[2] > 0]
    if not open_classes:
        return None
    suffix = class_suffix(old_name)
    if suffix:
        for key, name, _free in open_classes:
            if class_suffix(name) == suffix:
                return key
    return max(open_classes, key=lambda c: c[2])[0]
