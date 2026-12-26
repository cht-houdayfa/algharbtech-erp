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
    yearly average reaches the pass mark, else repeat; None without any mark, the director decides.

    has_next_level: True, False for the school's last level, None while the school has not said which it is: a
    pupil who passes then has no proposal, rather than a wrong departure."""
    if average is None:
        return None
    if _d(average) >= _d(pass_average if pass_average is not None else 10):
        if has_next_level is None:
            return None
        return "promoted" if has_next_level else "graduated"
    return "repeat"


def decision_fits(decision, has_next_level):
    """False for a promotion out of a level without a next one, or a completed school before its last level: a
    decision saved before the levels were set (or changed) no longer holds then."""
    if decision == "promoted":
        return has_next_level is True
    if decision == "graduated":
        return has_next_level is False
    return True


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


# ---------------------------------------------------------------------- timetable

WEEKDAYS = ("0", "1", "2", "3", "4", "5")  # Monday to Saturday
TIME_RE = re.compile(r"^([01]?\d|2[0-3])[:hH.]([0-5]\d)$")
DAY_START, DAY_END = 7.0, 20.0


def parse_time(value):
    """'08:30', '8h30', '8.30' or a float in hours -> hours as a float rounded to the minute; None if invalid."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        hours = float(value)
    else:
        match = TIME_RE.match(str(value or "").strip())
        if not match:
            return None
        hours = int(match.group(1)) + int(match.group(2)) / 60
    return round(hours * 60) / 60 if 0 <= hours < 24 else None


def format_time(hours):
    minutes = round(float(hours) * 60)
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def valid_lesson(start, end, minimum=0.25, maximum=4.0):
    """A lesson lies within the school day and lasts between a quarter of an hour and four hours."""
    if start is None or end is None:
        return False
    return DAY_START <= start < end <= DAY_END and minimum <= end - start + 1e-9 and end - start <= maximum + 1e-9


def overlaps(start1, end1, start2, end2):
    """Two lessons of the same day overlap when each starts before the other ends (back to back is fine)."""
    return start1 < end2 - 1e-9 and start2 < end1 - 1e-9


def clashes(lesson, others):
    """The lessons among others that overlap lesson on the same weekday; each is (weekday, start, end, ...)."""
    day, start, end = lesson[:3]
    return [o for o in others if o[0] == day and overlaps(start, end, o[1], o[2])]


# ---------------------------------------------------------------------- admissions

def normalize_phone(value):
    """A family's phone: Moroccan numbers as '06 12 34 56 78' (from 06…, +212 6…, 00212 6…),
    other international numbers kept as '+<digits>'; None when it is not a phone number."""
    raw = re.sub(r"[\s.\-()/]", "", str(value or ""))
    if raw.startswith("00"):
        raw = "+" + raw[2:]
    if raw.startswith("+212"):
        raw = "0" + raw[4:]
    if re.fullmatch(r"0[5-7]\d{8}", raw):
        return " ".join([raw[:2]] + [raw[i:i + 2] for i in range(2, 10, 2)])
    if re.fullmatch(r"\+[1-9]\d{7,14}", raw):
        return raw
    return None


def age_on(birth, on):
    """Whole years of age on a date (e.g. the 1st of September of the school year)."""
    if not birth or not on:
        return None
    return on.year - birth.year - ((on.month, on.day) < (birth.month, birth.day))


def rate(part, whole, digits=1):
    """part / whole as a percentage, rounded; None when there is nothing to measure."""
    if not whole:
        return None
    return round(100.0 * float(part) / float(whole), digits)


def paid_share(total, residual):
    """The share (0..1) of an invoice already paid, from its total and what is still due."""
    total, residual = float(total or 0), float(residual or 0)
    if total <= 0:
        return 1.0
    return min(1.0, max(0.0, (total - residual) / total))
