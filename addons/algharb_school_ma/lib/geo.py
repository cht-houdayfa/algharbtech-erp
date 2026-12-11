"""Live bus tracking helpers (pure, tested without Odoo): distances on the Earth, checking positions sent by a
phone, and when a bus counts as approaching a stop."""
import math

EARTH_RADIUS_M = 6371000.0
NEAR_M = 800          # a bus this close to the pupil's stop is "approaching"
AT_STOP_M = 80        # ... and this close, at the stop
STALE_S = 120         # no position for this long: the phone lost its signal or the page was closed
MAX_ACCURACY_M = 500  # fixes less precise than this are ignored (a phone locating itself by mobile towers)


def distance_m(lat1, lon1, lat2, lon2):
    """Great-circle distance in metres (haversine)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def position(lat, lon, accuracy=None):
    """(lat, lon, accuracy) as floats when they are a usable fix, else None."""
    try:
        lat, lon = float(lat), float(lon)
        accuracy = float(accuracy) if accuracy not in (None, "", False) else None
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(lat) and math.isfinite(lon)) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    if lat == 0 and lon == 0:  # a phone that has no fix yet
        return None
    if accuracy is not None and (not math.isfinite(accuracy) or accuracy < 0 or accuracy > MAX_ACCURACY_M):
        return None
    return lat, lon, accuracy


def approach(distance):
    """'at_stop', 'near' or 'far' for a bus at this distance (metres) from a stop; None when unknown."""
    if distance is None:
        return None
    if distance <= AT_STOP_M:
        return "at_stop"
    return "near" if distance <= NEAR_M else "far"
