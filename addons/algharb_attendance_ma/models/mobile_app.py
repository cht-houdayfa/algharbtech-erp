import datetime

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.ma_attendance import check_position, pairs, parse_datetime, work_day
from .common import MOBILE


class AlgharbAttendanceClock(models.AbstractModel):
    """The clock page of an employee's phone, called with their own key: everything concerns themselves only."""
    _name = "algharb.attendance.clock"
    _inherit = "algharb.attendance.tools"
    _description = "Phone clock-in"

    def _algharb_me(self):
        mobile = self.env["algharb.attendance.mobile"].sudo().search([("user_id", "=", self.env.uid)], limit=1)
        if not mobile or not mobile.employee_id.active:
            raise AccessError(self.env._("Phone clock-in is not open for your account: ask your employer."))
        return mobile

    def _algharb_today(self, employee):
        """(the working day, its readings as (local time, direction))."""
        default = self.env["algharb.attendance.schedule"].sudo().search(
            [("company_id", "=", employee.company_id.id), ("is_default", "=", True)], limit=1)
        schedule = employee.algharb_schedule_id or default
        start = schedule.start_hour if schedule else None
        now = self._algharb_now_local()
        today = work_day(now, start)
        found = self.env["algharb.attendance.punch"].sudo().search([
            ("employee_id", "=", employee.id), ("voided", "=", False),
            ("at", ">=", fields.Datetime.now() - datetime.timedelta(days=2))], order="at")
        punches = [(self._algharb_to_local(p.at), p.direction or "") for p in found]
        return today, [p for p in punches if work_day(p[0], start) == today]

    @api.model
    def algharb_info(self, phone_id=""):
        mobile = self._algharb_me()
        employee = mobile.employee_id
        _day, punches = self._algharb_today(employee)
        spans = pairs(punches)
        same = None
        if mobile.phone_hash and phone_id:
            same = mobile._algharb_same_phone(phone_id)
        requests = self.env["algharb.attendance.correction"].sudo().search(
            [("employee_id", "=", employee.id), ("requested_by", "=", self.env.uid)], limit=5)
        return {
            "name": employee.name, "company": employee.company_id.name, "enabled": self._algharb_has(MOBILE),
            "consent": bool(mobile.consent_date), "other_phone": same is False,
            "months": int(self.env["ir.config_parameter"].sudo().get_param("algharb_attendance.location_months") or 12),
            "punches": [{"time": at.strftime("%H:%M"), "direction": direction} for at, direction in punches],
            "next": "out" if spans and spans[-1][1] is None else "in",
            "requests": [r._algharb_row() for r in requests],
        }

    @api.model
    def algharb_consent(self):
        mobile = self._algharb_me()
        if not mobile.consent_date:
            mobile.consent_date = fields.Datetime.now()
        return True

    @api.model
    def algharb_punch(self, phone_id="", lat=None, lon=None, accuracy=None, direction=""):
        """One press of the button: the position is read then, checked, and only the distance is kept."""
        mobile = self._algharb_me()
        employee = mobile.employee_id
        if not self._algharb_has(MOBILE):
            return {"ok": False, "error": "subscription"}
        if not mobile.consent_date:
            return {"ok": False, "error": "consent"}
        if not phone_id or len(phone_id) < 16:
            return {"ok": False, "error": "phone"}
        sites = self.env["algharb.attendance.site"].sudo().search([("company_id", "=", employee.company_id.id)])
        error, site, away = check_position(sites._algharb_values(), lat, lon, accuracy)
        if error:
            return {"ok": False, "error": error, "distance": None if away is None else round(away)}
        # Only a phone that is at the site can become the employee's registered one.
        if not mobile._algharb_same_phone(phone_id):
            return {"ok": False, "error": "other_phone"}
        now = fields.Datetime.now()
        Punch = self.env["algharb.attendance.punch"].sudo()
        if Punch.search_count([("employee_id", "=", employee.id), ("origin", "=", "phone"), ("voided", "=", False),
                               ("at", ">", now - datetime.timedelta(seconds=60))]):
            return {"ok": False, "error": "again"}
        _day, punches = self._algharb_today(employee)
        spans = pairs(punches)
        way = direction if direction in ("in", "out") else "out" if spans and spans[-1][1] is None else "in"
        Punch.create({
            "company_id": employee.company_id.id, "employee_id": employee.id, "at": now, "direction": way,
            "origin": "phone", "site_id": site["id"], "distance": round(away), "accuracy": round(float(accuracy)),
            "dedup_key": f"phone|{employee.id}|{now:%Y-%m-%d %H:%M}",
        })
        return {"ok": True, "direction": way, "time": self._algharb_to_local(now).strftime("%H:%M")}

    @api.model
    def algharb_request(self, date, time, direction="", reason=""):
        """Asks for a reading that is missing (forgotten, or the phone refused): a manager decides."""
        mobile = self._algharb_me()
        reason = (reason or "").strip()[:200]
        if not reason:
            raise UserError(self.env._("Say why."))
        local = parse_datetime(f"{date} {time}")
        now = self._algharb_now_local()
        if not local or local > now or local < now - datetime.timedelta(days=31):
            raise UserError(self.env._("Enter a time of the last 31 days."))
        Correction = self.env["algharb.attendance.correction"].sudo()
        if Correction.search_count([("employee_id", "=", mobile.employee_id.id), ("state", "=", "requested")]) >= 10:
            raise UserError(self.env._("You already have several requests waiting for an answer."))
        Correction.create({
            "employee_id": mobile.employee_id.id, "kind": "add", "at": self._algharb_to_utc(local),
            "direction": direction if direction in ("in", "out") else False, "reason": reason,
            "requested_by": self.env.uid})
        return True
