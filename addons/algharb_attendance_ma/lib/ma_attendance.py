"""Attendance: pure helpers (no Odoo), tested on their own.

A punch is one reading: who, and when. A working day is built from the punches that fall in its window, which
opens a few hours before the shift starts, so a night shift stays on the day it began. Punches are paired in order
(in, out, in, out); a punch left alone is reported as missing its pair and never completed by guesswork.
"""
import datetime
import math
import re

DAY_OPENS_HOURS = 4     # a day's window opens this long before the shift starts
SAME_PUNCH_SECONDS = 60  # two readings this close are one gesture (double tap, device resend)
MAX_ACCURACY_M = 100     # a phone position vaguer than this is refused
IN, OUT = "in", "out"

HEADERS = {
    "code": ["ac no", "acno", "user id", "userid", "enroll no", "enrollno", "pin", "badge", "badge number", "card",
             "card no", "employee id", "employee no", "id", "no", "matricule", "code", "numero", "n badge",
             "رقم البطاقة", "الرقم", "رقم الموظف", "رقم المستخدم"],
    "datetime": ["datetime", "date time", "date/time", "timestamp", "punch time", "check time", "date et heure",
                 "horodatage", "التاريخ والوقت"],
    "date": ["date", "jour", "التاريخ", "اليوم"],
    "time": ["time", "heure", "الوقت", "الساعة"],
    "direction": ["state", "status", "in out", "direction", "type", "check type", "sens", "etat", "الحالة", "الاتجاه"],
}
_IN = {"in", "i", "c/in", "check in", "checkin", "check-in", "entree", "entrée", "e", "0", "دخول", "حضور"}
_OUT = {"out", "o", "c/out", "check out", "checkout", "check-out", "sortie", "s", "1", "خروج", "انصراف"}
_FORMATS = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d-%m-%Y %H:%M:%S",
            "%d-%m-%Y %H:%M", "%Y/%m/%d %H:%M:%S", "%Y/%m/%d %H:%M", "%d.%m.%Y %H:%M:%S", "%d.%m.%Y %H:%M",
            "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M")


def _norm(text):
    text = str(text or "").strip().lower().replace("é", "e").replace("è", "e")
    return re.sub(r"[\s_\-./()#°]+", " ", text).strip()


def direction(value):
    value = str(value or "").strip().lower()
    return IN if value in _IN else OUT if value in _OUT else ""


def parse_datetime(text):
    """A device's local date and time, or None. Day comes before month (Moroccan exports)."""
    text = re.sub(r"\s+", " ", str(text or "").strip())
    for fmt in _FORMATS:
        try:
            return datetime.datetime.strptime(text, fmt)
        except ValueError:
            pass
    return None


def badge_code(value):
    """The user number as devices print it: "0012", "12" and "12.0" (Excel) are the same person."""
    text = str(value or "").strip()
    if re.fullmatch(r"\d+\.0", text):
        text = text[:-2]
    return (text.lstrip("0") or "0") if text.isdigit() else text[:64]


def parse_punches(rows):
    """rows (lists of cells, header first) -> (punches, errors). punches: {line, code, at, direction};
    errors: {line, error}. Raises ValueError("columns") when the file has no number or no time column."""
    if not rows:
        raise ValueError("empty")
    aliases = {_norm(a): field for field, names in HEADERS.items() for a in names}
    columns = {}
    for index, title in enumerate(rows[0]):
        field = aliases.get(_norm(title))
        if field and field not in columns:
            columns[field] = index
    if "datetime" not in columns and "date" not in columns and "time" in columns:
        columns["datetime"] = columns.pop("time")  # device exports often head the full date and time "Time"
    if "code" not in columns or not ("datetime" in columns or ("date" in columns and "time" in columns)):
        raise ValueError("columns")
    punches, errors = [], []
    for line, row in enumerate(rows[1:], start=2):
        def cell(field):
            index = columns.get(field)
            return str(row[index]).strip() if index is not None and index < len(row) else ""
        raw_code = cell("code")
        if "datetime" in columns:
            at = parse_datetime(cell("datetime"))
        else:
            day = cell("date").split(" ")[0]
            clock = cell("time").split(" ")[-1]
            at = parse_datetime(f"{day} {clock}")
        if not raw_code:
            errors.append({"line": line, "error": "code"})
        elif not at:
            errors.append({"line": line, "error": "datetime"})
        else:
            punches.append({"line": line, "code": badge_code(raw_code), "at": at, "direction": direction(cell("direction"))})
    return punches, errors


def distance_m(lat1, lon1, lat2, lon2):
    """Great-circle distance in metres."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(a))


def check_position(sites, lat, lon, accuracy):
    """(error, site, distance): the nearest site (id, lat, lon, radius) accepting this position.
    error is "" or "position" / "no_site" / "accuracy" / "outside"."""
    try:
        lat, lon, accuracy = float(lat), float(lon), float(accuracy)
    except (TypeError, ValueError):
        return "position", None, None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and accuracy >= 0 and math.isfinite(accuracy)):
        return "position", None, None
    if not sites:
        return "no_site", None, None
    # the site whose edge is nearest (a large site can accept a position nearer to a small one's centre)
    site = min(sites, key=lambda s: distance_m(lat, lon, s["lat"], s["lon"]) - s["radius"])
    away = distance_m(lat, lon, site["lat"], site["lon"])
    if accuracy > MAX_ACCURACY_M:
        return "accuracy", site, away
    if away > site["radius"]:
        return "outside", site, away
    return "", site, away


def work_day(at, start_hour=None):
    """The date of the working day a local punch belongs to."""
    opens = 4.0 if start_hour is None else start_hour - DAY_OPENS_HOURS
    return (at - datetime.timedelta(hours=opens)).date()


def dedupe(punches):
    """Sorted punches without the repeats of one gesture. punches: (at, direction) tuples or longer."""
    out = []
    for punch in sorted(punches, key=lambda p: p[0]):
        if out and (punch[0] - out[-1][0]).total_seconds() < SAME_PUNCH_SECONDS:
            continue
        out.append(punch)
    return out


def pairs(punches):
    """[(in, out)] with None for a missing side. A punch with no direction takes the next one expected."""
    out, open_at = [], None
    for at, way, *_rest in dedupe(punches):
        way = way or (OUT if open_at else IN)
        if way == IN:
            if open_at:
                out.append((open_at, None))
            open_at = at
        elif open_at:
            out.append((open_at, at))
            open_at = None
        else:
            out.append((None, at))
    if open_at:
        out.append((open_at, None))
    return out


def day_sheet(day, punches, schedule=None, closed=True, off=""):
    """One employee's day. schedule: {start, end (hours), break (minutes), grace (minutes), days (weekdays 0..6)}.
    off: "holiday" or "leave" when no work is due. closed: the day's window is over.

    status: present, incomplete (a punch is missing), absent, off (rest day), holiday, leave, expected (not yet).
    """
    spans = pairs(punches)
    complete = [(a, b) for a, b in spans if a and b]
    worked = sum((b - a).total_seconds() for a, b in complete) / 60
    missing = len(spans) - len(complete)
    due = bool(schedule) and day.weekday() in schedule["days"] and not off
    result = {"first_in": next((a for a, _b in spans if a), None),
              "last_out": next((b for _a, b in reversed(spans) if b), None),
              "pairs": spans, "late": 0, "early": 0, "extra": 0, "scheduled": 0, "missing": missing}
    if schedule:
        start = datetime.datetime.combine(day, datetime.time()) + datetime.timedelta(hours=schedule["start"])
        end = datetime.datetime.combine(day, datetime.time()) + datetime.timedelta(hours=schedule["end"])
        if end <= start:
            end += datetime.timedelta(days=1)
        length = (end - start).total_seconds() / 60
        planned = max(length - schedule["break"], 0)
        # One stretch covering most of the day: the lunch break was not punched, so it is taken off.
        if len(complete) == 1 and worked > length / 2 + schedule["break"]:
            worked -= schedule["break"]
        if due:
            result["scheduled"] = round(planned)
            if result["first_in"]:
                late = (result["first_in"] - start).total_seconds() / 60
                result["late"] = round(late) if late > schedule["grace"] else 0
            if result["last_out"] and not missing:
                early = (end - result["last_out"]).total_seconds() / 60
                result["early"] = round(early) if early > schedule["grace"] else 0
        if complete and not missing:
            result["extra"] = max(round(worked - (planned if due else 0)), 0)
    result["worked"] = round(worked)
    if spans:
        # Still at work on the running day: the departure is not missing yet.
        at_work = not closed and missing == 1 and spans[-1][0] is not None and spans[-1][1] is None
        result["status"] = "incomplete" if missing and not at_work else "present"
    elif off:
        result["status"] = off
    elif not due:
        result["status"] = "off"
    else:
        result["status"] = "absent" if closed else "expected"
    return result


def phone_login(phone):
    """A Moroccan mobile number as a login: digits only, 0XXXXXXXXX (+212 / 00212 accepted); None if it is not one."""
    digits = re.sub(r"[\s.\-()]", "", phone or "")
    digits = re.sub(r"^(\+|00)212", "0", digits)
    return digits if re.fullmatch(r"0[5-7]\d{8}", digits) else None
