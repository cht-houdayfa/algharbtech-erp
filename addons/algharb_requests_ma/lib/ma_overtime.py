"""Overtime split by rate (Labour Code art. 201, non-agricultural work): +25 % between 6:00 and 21:00 and +50 %
at night on a working day; +50 % and +100 % on the weekly rest day or a public holiday."""
import datetime

DAY_STARTS, NIGHT_STARTS = 6.0, 21.0


def overtime_split(day, hour_from, hour_to, rest) -> dict:
    """{"25", "50", "100"}: the hours of one stretch at each rate. An end at or before the start is on the next
    day; rest(date) tells whether a date is a day off, asked for each day the stretch touches."""
    out = {"25": 0.0, "50": 0.0, "100": 0.0}
    end = hour_to if hour_to > hour_from else hour_to + 24
    cuts = [c + 24 * n for n in (0, 1) for c in (0.0, DAY_STARTS, NIGHT_STARTS)]
    points = sorted({hour_from, end, *(c for c in cuts if hour_from < c < end)})
    for start, stop in zip(points, points[1:]):
        on = day + datetime.timedelta(days=int(start // 24))
        night = not DAY_STARTS <= start % 24 < NIGHT_STARTS
        if rest(on):
            out["100" if night else "50"] += stop - start
        else:
            out["50" if night else "25"] += stop - start
    return {key: round(value, 2) for key, value in out.items()}
