"""School bus timetable rules, without Odoo: which trip a pupil takes on a weekday, when two special trips of a route
clash, and until when a family may say their child will not ride."""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

SCHOOL_DAYS = "012345"  # Monday to Saturday: a new trip's days
ALL_DAYS = "0123456"    # Sunday allowed too (an exceptional school day)


def weekdays(value):
    """The weekdays of a trip ("024" -> {0, 2, 4}); unknown characters are ignored."""
    return {int(c) for c in str(value or "") if c in ALL_DAYS}


def days_string(days):
    return "".join(str(d) for d in sorted({int(d) for d in days if str(d) in ALL_DAYS}))


def pick_trip(trips, weekday, level_id):
    """The trip a pupil of a level takes on a weekday, one way, among a route's trips that way:
    trips = [(id, is_main, weekdays, level_ids)]. A special trip for the pupil's level wins, then a special trip for
    every level, then the route's main trip. None when no trip runs that day."""
    running = [t for t in trips if weekday in t[2]]
    for test in (lambda t: not t[1] and level_id in t[3], lambda t: not t[1] and not t[3], lambda t: t[1]):
        found = [t for t in running if test(t)]
        if found:
            return found[0][0]
    return None


def specials_clash(a, b):
    """Whether two special trips of a route the same way would both claim a pupil: they share a weekday and
    either both are for every level or they share a level. a, b = (weekdays, level_ids)."""
    if not a[0] & b[0]:
        return False
    if not a[1] and not b[1]:
        return True
    return bool(a[1] & b[1])


def shifted(stop_time, main_start, trip_start, is_main):
    """A stop's time on a trip: the stop's time on the main trip, moved by as much as the trip leaves later or
    earlier than the main one. None when it cannot be known."""
    if not stop_time:
        return None
    if is_main:
        return stop_time
    if not main_start or not trip_start:
        return None
    value = stop_time + (trip_start - main_start)
    return value if 0 <= value < 24 else None


def with_minutes(hours, minutes):
    """A time in hours moved by whole minutes (a pupil's own adjustment); None stays None or out of the day."""
    if hours is None:
        return None
    value = hours + (minutes or 0) / 60.0
    return value if 0 <= value < 24 else None


def skip_deadline(day, departure, minutes, tz_name):
    """Until when (naive UTC) a family may say their child will not ride a trip leaving at `departure` (hours) on
    `day`: `minutes` before the departure. None when the trip has no time: until the day is over."""
    tz = ZoneInfo(tz_name or "Africa/Casablanca")
    if departure:
        h = int(departure)
        m = int(round((departure - h) * 60))
        local = datetime.combine(day, time(min(h, 23), min(m, 59)), tzinfo=tz) - timedelta(minutes=minutes or 0)
    else:
        local = datetime.combine(day + timedelta(days=1), time(0, 0), tzinfo=tz)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


CITY_KMH = 18.0  # a school bus's average speed in town, stops included


def eta_minutes(now_min, planned_min=None, delay_min=0.0, calibrated=False, distance=None, speed_kmh=0.0):
    """Minutes until the bus reaches a stop, or None when nothing tells it.
    Once the bus has passed a stop of its trip (calibrated), the timetable moved by the delay seen there is used.
    Before that, the distance at the bus's speed (a town average when slow or stopped), but not earlier than the
    timetable (a bus waiting near the stop before its time is not "arriving"); with neither, the timetable as if on
    time. Never below 0."""
    by_time = None if planned_min is None else planned_min + ((delay_min or 0.0) if calibrated else 0.0) - now_min
    by_distance = None if distance is None else distance / (max(speed_kmh or 0.0, CITY_KMH) * 1000 / 60)
    if calibrated and by_time is not None:
        value = by_time
    elif by_distance is not None:
        value = by_distance if by_time is None else max(by_distance, by_time)
    else:
        value = by_time
    return None if value is None else max(0, int(round(value)))


LATE_MINUTES = 10  # a pupil picked up or dropped off this much after their time is shown as late


def gap_minutes(planned, actual_min):
    """Minutes between a pupil's time (hours) and when it happened (minutes since midnight): above 0 late, below 0
    early; None when either is unknown."""
    if planned is None or actual_min is None:
        return None
    return int(round(actual_min - planned * 60))


def is_late(gap):
    return gap is not None and gap >= LATE_MINUTES
