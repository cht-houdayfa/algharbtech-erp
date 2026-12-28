import json
import logging

from odoo import fields, http
from odoo.http import request

from ..lib.ma_attendance import direction, parse_datetime

_logger = logging.getLogger(__name__)
MAX_PUNCHES = 1000
MAX_BYTES = 512 * 1024


class AlgharbAttendanceDevices(http.Controller):
    """Where a device, a bridge or another system sends its readings, with the secret given for it:

        POST /algharb/attendance/punches
        Authorization: Bearer <token>
        {"punches": [{"code": "12", "at": "2026-12-28 08:31:00", "direction": "in"}]}

    "at" is the local time shown by the device. Only new readings are recorded, so sending again is harmless.
    """

    @http.route("/algharb/attendance/punches", type="http", auth="public", methods=["POST"], csrf=False,
                save_session=False)
    def receive(self, **kw):
        headers = request.httprequest.headers
        token = headers.get("Authorization", "")
        source = request.env["algharb.attendance.source"]._algharb_by_token(token.removeprefix("Bearer ").strip())
        if not source:
            _logger.warning("Attendance readings refused (unknown secret) from %s", request.httprequest.remote_addr)
            return request.make_json_response({"error": "unauthorized"}, status=401)
        if not request.env["algharb.attendance.tools"].sudo()._algharb_has("att_devices"):
            return request.make_json_response({"error": "subscription"}, status=403)
        if (request.httprequest.content_length or 0) > MAX_BYTES:
            return request.make_json_response({"error": "too_large"}, status=413)
        try:
            body = json.loads(request.httprequest.get_data())
            items = body["punches"]
            assert isinstance(items, list) and len(items) <= MAX_PUNCHES
        except (ValueError, KeyError, TypeError, AssertionError):
            return request.make_json_response({"error": "invalid", "max": MAX_PUNCHES}, status=400)
        readings, invalid = [], 0
        for item in items:
            at = parse_datetime(item.get("at")) if isinstance(item, dict) else None
            code = str(item.get("code") or "").strip() if at else ""
            if not code:
                invalid += 1
                continue
            readings.append({"code": code, "at": at, "direction": direction(item.get("direction"))})
        env = request.env(su=True)
        result = env["algharb.attendance.punch"]._algharb_record(source.company_id, readings, "device", source=source)
        source.last_seen = fields.Datetime.now()
        return request.make_json_response({"added": result["added"], "duplicates": result["duplicates"],
                                           "rejected": result["rejected"] + invalid})
