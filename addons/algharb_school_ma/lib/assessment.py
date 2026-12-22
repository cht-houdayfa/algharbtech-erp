"""Pure helpers of continuous assessment (marks, class councils, early warning), tested without Odoo.

Marks are kept out of 20 everywhere; a level marked out of 10 (primary school, as Massar) only shows and types
them out of 10.
"""
from decimal import ROUND_HALF_UP, Decimal

STATUSES = ("given", "absent", "exempt")
DISTINCTIONS = ("honour", "congrats", "encourage", "warning", "reprimand")
BUCKETS = ((0, 8), (8, 10), (10, 12), (12, 14), (14, 16), (16, 21))
CENT = Decimal("0.01")


def _d(value):
    return Decimal(str(value))


def _q(value):
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def to_scale(mark20, scale):
    """A mark out of 20 as shown on a level's scale (10 or 20)."""
    if mark20 is None:
        return None
    return _q(_d(mark20) * _d(scale) / Decimal(20))


def from_scale(value, scale):
    """A mark typed on a level's scale, kept out of 20. None if it is not a number between 0 and the scale."""
    try:
        value = _d(str(value).strip().replace(",", "."))
    except Exception:  # noqa: BLE001 - anything unreadable is not a mark
        return None
    if not value.is_finite() or not 0 <= value <= _d(scale):
        return None
    return _q(value * Decimal(20) / _d(scale))


def effective(status, mark, makeup=None, absent_zero=True):
    """The mark that counts: the mark itself; for an absence the make-up test, else 0 or nothing (school's
    choice); nothing for an exempted pupil."""
    if status == "exempt":
        return None
    if status == "absent":
        if makeup is not None:
            return _d(makeup)
        return Decimal(0) if absent_zero else None
    return None if mark is None else _d(mark)


def subject_mark(tests, activity=None, oral=None, activity_weight=0, oral_weight=0):
    """A pupil's average in a subject: the tests' mean, the integrated activities and the oral each weighing as
    many tests as the level says. Missing parts are left out; None without any mark."""
    total, weight = Decimal(0), Decimal(0)
    for mark in tests:
        if mark is not None:
            total += _d(mark)
            weight += 1
    for mark, w in ((activity, activity_weight), (oral, oral_weight)):
        w = _d(w or 0)
        if mark is not None and w > 0:
            total += _d(mark) * w
            weight += w
    return _q(total / weight) if weight else None


def suggested_distinction(average, thresholds):
    """What the class council is proposed for a term's average out of 20: honour roll, congratulations,
    encouragement, or a warning under the floor. thresholds: honour, congrats, encourage, warning."""
    if average is None:
        return None
    avg = _d(average)
    for key in ("honour", "congrats", "encourage"):
        floor = thresholds.get(key)
        if floor and avg >= _d(floor):
            return key
    floor = thresholds.get("warning")
    if floor and avg < _d(floor):
        return "warning"
    return None


def distribution(averages):
    """How many averages fall in each band: <8, 8-10, 10-12, 12-14, 14-16, 16+."""
    counts = [0] * len(BUCKETS)
    for avg in averages:
        if avg is None:
            continue
        avg = _d(avg)
        for i, (low, high) in enumerate(BUCKETS):
            if low <= avg < high:
                counts[i] += 1
                break
    return counts


def success_rate(averages, pass_mark=10):
    """Share (percent) of the averages at or above the pass mark; None without any average."""
    given = [_d(a) for a in averages if a is not None]
    if not given:
        return None
    return _q(Decimal(sum(1 for a in given if a >= _d(pass_mark))) * 100 / len(given))


def mean(values):
    given = [_d(v) for v in values if v is not None]
    return _q(sum(given) / len(given)) if given else None


def risk_reasons(average, previous=None, floor=10, drop=2):
    """Why a pupil needs attention: an average under the floor ("low"), or a fall of at least `drop` points since
    the previous term ("drop")."""
    reasons = []
    if average is None:
        return reasons
    avg = _d(average)
    if floor and avg < _d(floor):
        reasons.append("low")
    if previous is not None and drop and _d(previous) - avg >= _d(drop):
        reasons.append("drop")
    return reasons
