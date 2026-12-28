import base64
import binascii
import calendar
import datetime
import re
from urllib.parse import urlencode

from odoo import api, models
from odoo.exceptions import UserError

from ..lib.ma_attendance import badge_code, day_sheet, parse_datetime, parse_punches, phone_login, work_day
from ..lib.ma_files import read_rows
from .common import CLOCK, DEVICES, MOBILE

LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_FILE = 5 * 1024 * 1024


class AlgharbAttendance(models.AbstractModel):
    """The web frontend's attendance screens (attendance managers)."""
    _name = "algharb.attendance"
    _inherit = "algharb.attendance.tools"
    _description = "Attendance"

    # ------------------------------------------------------------------ helpers
    def _algharb_get(self, model, record_id):
        """A record of the current company, read with full rights once the manager's right is checked."""
        record = self.env[model].sudo().with_context(active_test=False).search(
            [("id", "=", int(record_id or 0)), ("company_id", "=", self.env.company.id)])
        if not record:
            raise UserError(self.env._("This record was not found."))
        return record

    def _algharb_default_schedule(self):
        return self.env["algharb.attendance.schedule"].sudo().search(
            [("company_id", "=", self.env.company.id), ("is_default", "=", True)], limit=1)

    def _algharb_holidays(self, first, last):
        """The public holidays of the period (days off for the whole company)."""
        start = self._algharb_to_utc(datetime.datetime.combine(first, datetime.time()))
        end = self._algharb_to_utc(datetime.datetime.combine(last, datetime.time(23, 59)))
        leaves = self.env["resource.calendar.leaves"].sudo().search([
            ("resource_id", "=", False), ("company_id", "in", [False, self.env.company.id]),
            ("date_from", "<=", end), ("date_to", ">=", start)])
        days = set()
        for leave in leaves:
            day, until = self._algharb_to_local(leave.date_from).date(), self._algharb_to_local(leave.date_to).date()
            while day <= until:
                days.add(day)
                day += datetime.timedelta(days=1)
        return days

    def _algharb_leaves(self, employees, first, last):
        """{(employee id, day)} of approved time off, when the time off app is installed."""
        if "hr.leave" not in self.env:
            return set()
        out = set()
        for leave in self.env["hr.leave"].sudo().search([
                ("employee_id", "in", employees.ids), ("state", "=", "validate"),
                ("request_date_from", "<=", last), ("request_date_to", ">=", first)]):
            day = leave.request_date_from
            while day <= leave.request_date_to:
                out.add((leave.employee_id.id, day))
                day += datetime.timedelta(days=1)
        return out

    def _algharb_sheets(self, employees, first, last):
        """{employee id: [(day sheet, its records)] for each day of the period up to today}."""
        now = self._algharb_now_local()
        default = self._algharb_default_schedule()
        margin = datetime.timedelta(days=2)
        punches = self.env["algharb.attendance.punch"].sudo().search([
            ("company_id", "=", self.env.company.id), ("employee_id", "in", employees.ids), ("voided", "=", False),
            ("at", ">=", datetime.datetime.combine(first, datetime.time()) - margin),
            ("at", "<=", datetime.datetime.combine(last, datetime.time()) + margin)], order="at")
        by_employee = {}
        for punch in punches:
            by_employee.setdefault(punch.employee_id.id, []).append((self._algharb_to_local(punch.at), punch))
        holidays, leaves = self._algharb_holidays(first, last), self._algharb_leaves(employees, first, last)
        out = {}
        for employee in employees.sudo():
            schedule = (employee.algharb_schedule_id or default)._algharb_values()
            start = schedule["start"] if schedule else None
            days = {}
            for local, punch in by_employee.get(employee.id, []):
                days.setdefault(work_day(local, start), []).append((local, punch.direction or "", punch))
            current = work_day(now, start)
            hired = employee.create_date and self._algharb_to_local(employee.create_date).date()
            rows, day = [], first
            while day <= min(last, current):
                found = days.get(day, [])
                # Before the employee was in the system and without any reading, nothing was expected of them.
                if found or not hired or day >= hired:
                    off = "holiday" if day in holidays else "leave" if (employee.id, day) in leaves else ""
                    sheet = day_sheet(day, [(a, d) for a, d, _p in found], schedule, closed=day < current, off=off)
                    rows.append((day, sheet, found))
                day += datetime.timedelta(days=1)
            out[employee.id] = rows
        return out

    @staticmethod
    def _algharb_day_row(day, sheet):
        hour = lambda value: value.strftime("%H:%M") if value else ""
        return {"date": day.isoformat(), "status": sheet["status"], "first_in": hour(sheet["first_in"]),
                "last_out": hour(sheet["last_out"]), "worked": sheet["worked"], "late": sheet["late"],
                "early": sheet["early"], "extra": sheet["extra"], "missing": sheet["missing"],
                "scheduled": sheet["scheduled"]}

    def _algharb_tracked(self, first, last):
        """The employees whose attendance is followed: with a badge number, phone clock-in, or a reading."""
        company = self.env.company.id
        ids = set(self.env["algharb.attendance.badge"].sudo().search([("company_id", "=", company)]).employee_id.ids)
        ids |= set(self.env["algharb.attendance.mobile"].sudo().search([("company_id", "=", company)]).employee_id.ids)
        ids |= set(self.env["algharb.attendance.punch"].sudo().search([
            ("company_id", "=", company), ("employee_id", "!=", False),
            ("at", ">=", datetime.datetime.combine(first, datetime.time()) - datetime.timedelta(days=1)),
            ("at", "<=", datetime.datetime.combine(last, datetime.time()) + datetime.timedelta(days=2))]).employee_id.ids)
        return self.env["hr.employee"].sudo().search([("id", "in", list(ids)), ("company_id", "=", company)], order="name")

    def _algharb_features(self):
        return {"devices": self._algharb_has(DEVICES), "mobile": self._algharb_has(MOBILE)}

    def _algharb_unknown(self):
        groups = self.env["algharb.attendance.punch"].sudo()._read_group(
            [("company_id", "=", self.env.company.id), ("employee_id", "=", False), ("code", "!=", False),
             ("voided", "=", False)], ["code"], ["__count"], order="code", limit=200)
        return [{"code": code, "count": count} for code, count in groups]

    # ------------------------------------------------------------------ sheets
    @api.model
    def algharb_day(self, date=None):
        self._algharb_check_manager()
        today = self._algharb_now_local().date()
        day = datetime.date.fromisoformat(date) if date else today
        day = min(day, today)
        employees = self._algharb_tracked(day, day)
        sheets = self._algharb_sheets(employees, day, day)
        rows = []
        for employee in employees:
            for found, sheet, _punches in sheets[employee.id]:
                rows.append({**self._algharb_day_row(found, sheet), "employee_id": employee.id,
                             "employee": employee.name, "job": employee.job_title or ""})
        company = self.env.company.id
        return {"date": day.isoformat(), "today": today.isoformat(), "rows": rows, "features": self._algharb_features(),
                "unknown": self._algharb_unknown(),
                "pending": self.env["algharb.attendance.correction"].sudo().search_count(
                    [("company_id", "=", company), ("state", "=", "requested")]),
                "has_schedule": bool(self._algharb_default_schedule()),
                "employees": [{"id": e.id, "name": e.name} for e in self.env["hr.employee"].sudo().search(
                    [("company_id", "=", company)], order="name")]}

    @staticmethod
    def _algharb_period(year, month):
        year, month = int(year), int(month)
        if not (2000 <= year <= 2100 and 1 <= month <= 12):
            raise UserError("Invalid period")
        return datetime.date(year, month, 1), datetime.date(year, month, calendar.monthrange(year, month)[1])

    @api.model
    def algharb_month(self, year, month):
        """Each followed employee's month in figures. Extra time and absences are for the manager to read: nothing
        goes to a payslip from here."""
        self._algharb_check_manager()
        first, last = self._algharb_period(year, month)
        employees = self._algharb_tracked(first, last)
        sheets = self._algharb_sheets(employees, first, last)
        rows = []
        for employee in employees:
            days = [s for _d, s, _p in sheets[employee.id]]
            rows.append({
                "employee_id": employee.id, "employee": employee.name,
                "present": sum(1 for s in days if s["status"] in ("present", "incomplete")),
                "absent": sum(1 for s in days if s["status"] == "absent"),
                "incomplete": sum(1 for s in days if s["status"] == "incomplete"),
                "late_days": sum(1 for s in days if s["late"]), "late": sum(s["late"] for s in days),
                "early": sum(s["early"] for s in days), "worked": sum(s["worked"] for s in days),
                "extra": sum(s["extra"] for s in days),
            })
        return {"rows": rows}

    @api.model
    def algharb_employee_month(self, employee_id, year, month):
        self._algharb_check_manager()
        first, last = self._algharb_period(year, month)
        employee = self._algharb_get("hr.employee", employee_id)
        sheets = self._algharb_sheets(employee, first, last)
        days = []
        for day, sheet, punches in sheets[employee.id]:
            days.append({**self._algharb_day_row(day, sheet), "punches": [{
                "id": p.id, "time": local.strftime("%H:%M"), "date": local.date().isoformat(), "origin": p.origin,
                "direction": d, "site": p.site_id.name or "", "distance": round(p.distance)} for local, d, p in punches]})
        return {"employee": {"id": employee.id, "name": employee.name}, "days": days}

    # ------------------------------------------------------------------ corrections
    def _algharb_moment(self, date, time):
        local = parse_datetime(f"{date} {time}")
        if not local:
            raise UserError(self.env._("Enter the date and the time."))
        now = self._algharb_now_local()
        if local > now or local < now - datetime.timedelta(days=62):
            raise UserError(self.env._("A correction concerns a time of the last two months."))
        return self._algharb_to_utc(local)

    @api.model
    def algharb_corrections(self):
        self._algharb_check_manager()
        found = self.env["algharb.attendance.correction"].sudo().search(
            [("company_id", "=", self.env.company.id)], order="state desc, id desc", limit=100)
        return {"rows": [c._algharb_row() for c in found]}

    @api.model
    def algharb_correct(self, employee_id, date, time, direction="", reason=""):
        """A reading added by a manager, kept with its author and reason."""
        self._algharb_check_manager()
        employee = self._algharb_get("hr.employee", employee_id)
        reason = (reason or "").strip()[:200]
        if not reason:
            raise UserError(self.env._("Say why."))
        correction = self.env["algharb.attendance.correction"].sudo().create({
            "employee_id": employee.id, "kind": "add", "at": self._algharb_moment(date, time),
            "direction": direction if direction in ("in", "out") else False, "reason": reason,
            "requested_by": self.env.uid})
        correction._algharb_decide(True)
        return correction._algharb_row()

    @api.model
    def algharb_cancel_punch(self, punch_id, reason=""):
        self._algharb_check_manager()
        punch = self._algharb_get("algharb.attendance.punch", punch_id)
        reason = (reason or "").strip()[:200]
        if not reason:
            raise UserError(self.env._("Say why."))
        if not punch.employee_id or punch.voided:
            raise UserError(self.env._("This reading cannot be cancelled."))
        correction = self.env["algharb.attendance.correction"].sudo().create({
            "employee_id": punch.employee_id.id, "kind": "void", "at": punch.at, "punch_id": punch.id,
            "reason": reason, "requested_by": self.env.uid})
        correction._algharb_decide(True)
        return correction._algharb_row()

    @api.model
    def algharb_correction_decide(self, correction_id, approve):
        self._algharb_check_manager()
        correction = self._algharb_get("algharb.attendance.correction", correction_id)
        correction._algharb_decide(bool(approve))
        return correction._algharb_row()

    # ------------------------------------------------------------------ devices and files
    @api.model
    def algharb_import(self, content, filename, commit=False):
        """A device's export (Excel or CSV): what it holds, then (commit) its records."""
        self._algharb_check_manager()
        self._algharb_require(DEVICES)
        try:
            data = base64.b64decode(content or "", validate=True)
            if len(data) > MAX_FILE:
                raise ValueError("file_too_large")
            punches, errors = parse_punches(read_rows(data, filename or ""))
        except (ValueError, binascii.Error) as error:
            code = str(error) if isinstance(error, ValueError) else "file_unreadable"
            return {"ok": False, "error": code}
        owners = self.env["algharb.attendance.punch"]._algharb_owners(self.env.company)
        summary = {
            "ok": True, "count": len(punches), "errors": errors[:50], "error_count": len(errors),
            "unknown": sorted({p["code"] for p in punches if p["code"] not in owners})[:50],
            "first": min((p["at"] for p in punches), default=None), "last": max((p["at"] for p in punches), default=None),
        }
        summary["first"] = summary["first"] and summary["first"].strftime("%Y-%m-%d")
        summary["last"] = summary["last"] and summary["last"].strftime("%Y-%m-%d")
        if commit:
            summary.update(self.env["algharb.attendance.punch"]._algharb_record(self.env.company, punches, "file"))
        return summary

    @api.model
    def algharb_assign(self, code, employee_id):
        """Gives an unknown number to an employee, with the readings already received under it."""
        self._algharb_check_manager()
        employee = self._algharb_get("hr.employee", employee_id)
        code = badge_code(code)
        self._algharb_set_code(employee, code)
        punches = self.env["algharb.attendance.punch"].sudo().search(
            [("company_id", "=", self.env.company.id), ("employee_id", "=", False), ("code", "=", code)])
        punches.write({"employee_id": employee.id})
        return len(punches)

    def _algharb_set_code(self, employee, code):
        Badge = self.env["algharb.attendance.badge"].sudo()
        if not code:
            Badge.search([("employee_id", "=", employee.id)]).unlink()
            return
        other = Badge.search([("company_id", "=", self.env.company.id), ("code", "=", code)])
        if other and other.employee_id != employee:
            raise UserError(self.env._("This number already belongs to another employee."))
        if not other:
            Badge.create({"employee_id": employee.id, "code": code})

    # ------------------------------------------------------------------ employees
    @api.model
    def algharb_employees(self):
        self._algharb_check_manager()
        company = self.env.company.id
        badges, mobiles = {}, {}
        for badge in self.env["algharb.attendance.badge"].sudo().search([("company_id", "=", company)]):
            badges.setdefault(badge.employee_id.id, []).append(badge.code)
        for mobile in self.env["algharb.attendance.mobile"].sudo().search([("company_id", "=", company)]):
            mobiles[mobile.employee_id.id] = mobile
        rows = []
        for employee in self.env["hr.employee"].sudo().search([("company_id", "=", company)], order="name"):
            mobile = mobiles.get(employee.id)
            rows.append({
                "id": employee.id, "name": employee.name, "job": employee.job_title or "",
                "schedule_id": employee.algharb_schedule_id.id or False, "codes": badges.get(employee.id, []),
                "mobile": bool(mobile), "phone_registered": bool(mobile and mobile.phone_hash),
                "consent": bool(mobile and mobile.consent_date),
                "pending": bool(mobile and mobile.portal_account and not mobile.user_id.login_date),
            })
        return {"rows": rows, "features": self._algharb_features(),
                "schedules": [s._algharb_row() for s in self.env["algharb.attendance.schedule"].sudo().search(
                    [("company_id", "=", company)])]}

    @api.model
    def algharb_employee_save(self, employee_id, schedule_id=False, code=""):
        self._algharb_check_manager()
        employee = self._algharb_get("hr.employee", employee_id)
        schedule = self._algharb_get("algharb.attendance.schedule", schedule_id) if schedule_id else False
        employee.algharb_schedule_id = schedule
        code = badge_code(code)
        current = self.env["algharb.attendance.badge"].sudo().search([("employee_id", "=", employee.id)])
        if code not in current.mapped("code"):
            self.env["algharb.attendance.badge"].sudo().search([("employee_id", "=", employee.id)]).unlink()
            if code:
                self.algharb_assign(code, employee.id)
        return True

    # ------------------------------------------------------------------ phone clock-in accounts
    @api.model
    def algharb_mobile_invite(self, employee_id, lang="fr", link_base=""):
        """Lets the employee clock in from their phone. Someone who already signs in keeps their account; the
        others get one (work email, else mobile number) and a link to choose their password, valid 6 days."""
        self._algharb_check_manager()
        self._algharb_require(MOBILE)
        employee = self._algharb_get("hr.employee", employee_id)
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        lang = lang if lang in LANGS else "fr"
        Users = self.env["res.users"].sudo().with_context(active_test=False)
        Mobile = self.env["algharb.attendance.mobile"].sudo().with_context(active_test=False)
        mobile = Mobile.search([("employee_id", "=", employee.id)])
        if mobile:
            mobile.active = True
            user = mobile.user_id
            if mobile.portal_account:
                user.active = True
        elif employee.user_id:
            mobile = Mobile.create({"employee_id": employee.id, "user_id": employee.user_id.id})
            user = employee.user_id
        else:
            email = (employee.work_email or "").strip().lower()
            login = email if EMAIL.match(email) else phone_login(employee.mobile_phone or employee.work_phone)
            if not login:
                raise UserError(self.env._("Enter the employee's work email or mobile number first."))
            if Users.search_count([("login", "=ilike", login)]):
                raise UserError(self.env._("This mobile number or email address is already used by another account."))
            odoo_lang = LANGS[lang] if self.env["res.lang"]._lang_get(LANGS[lang]) else self.env.lang
            company = self.env.company
            user = Users.with_context(no_reset_password=True).create({
                "name": employee.name, "login": login, "email": email or False, "lang": odoo_lang,
                "company_id": company.id, "company_ids": [(6, 0, [company.id])],
                "group_ids": [(6, 0, [self.env.ref("base.group_portal").id, self.env.ref(CLOCK).id])],
            })
            mobile = Mobile.create({"employee_id": employee.id, "user_id": user.id, "portal_account": True})
        if mobile.portal_account and not user.login_date:
            url = f"{link_base}/{lang}/invite?{urlencode({'token': user.partner_id._algharb_invite_token()})}"
        else:
            url = f"{link_base}/{lang}/clock"
        return {"url": url, "login": user.login, "name": employee.name}

    def _algharb_mobile_of(self, employee_id):
        employee = self._algharb_get("hr.employee", employee_id)
        mobile = self.env["algharb.attendance.mobile"].sudo().search([("employee_id", "=", employee.id)])
        if not mobile:
            raise UserError(self.env._("This record was not found."))
        return mobile

    @api.model
    def algharb_mobile_reset_phone(self, employee_id):
        """Forgets the registered phone (lost or replaced): the next one used takes its place."""
        self._algharb_check_manager()
        self._algharb_mobile_of(employee_id).phone_hash = False
        return True

    @api.model
    def algharb_mobile_disable(self, employee_id):
        self._algharb_check_manager()
        self._algharb_mobile_of(employee_id)._algharb_disable()
        return True

    # ------------------------------------------------------------------ settings
    @api.model
    def algharb_setup(self):
        self._algharb_check_manager()
        domain = [("company_id", "=", self.env.company.id)]
        return {
            "features": self._algharb_features(),
            "sites": [s._algharb_row() for s in self.env["algharb.attendance.site"].sudo().search(domain)],
            "schedules": [s._algharb_row() for s in self.env["algharb.attendance.schedule"].sudo().search(domain)],
            "sources": [s._algharb_row() for s in self.env["algharb.attendance.source"].sudo().search(domain)],
        }

    @api.model
    def algharb_site_save(self, vals):
        self._algharb_check_manager()
        self._algharb_require(MOBILE)
        vals = vals or {}
        data = {"name": (vals.get("name") or "").strip()[:100], "latitude": float(vals.get("latitude") or 0),
                "longitude": float(vals.get("longitude") or 0), "radius": int(vals.get("radius") or 100)}
        if not data["name"]:
            raise UserError(self.env._("Enter a name."))
        if vals.get("id"):
            self._algharb_get("algharb.attendance.site", vals["id"]).write(data)
        else:
            self.env["algharb.attendance.site"].sudo().create({**data, "company_id": self.env.company.id})
        return True

    @api.model
    def algharb_schedule_save(self, vals):
        self._algharb_check_manager()
        vals = vals or {}
        days = {int(d) for d in vals.get("days") or []}
        data = {"name": (vals.get("name") or "").strip()[:100], "start_hour": float(vals.get("start") or 0),
                "end_hour": float(vals.get("end") or 0), "break_minutes": int(vals.get("break") or 0),
                "grace_minutes": int(vals.get("grace") or 0), "is_default": bool(vals.get("default")),
                **{f: i in days for i, f in enumerate(("mon", "tue", "wed", "thu", "fri", "sat", "sun"))}}
        if not data["name"] or not days:
            raise UserError(self.env._("Enter a name and at least one working day."))
        if data["is_default"]:
            self._algharb_default_schedule().filtered(lambda s: s.id != int(vals.get("id") or 0)).is_default = False
        if vals.get("id"):
            self._algharb_get("algharb.attendance.schedule", vals["id"]).write(data)
        else:
            self.env["algharb.attendance.schedule"].sudo().create({**data, "company_id": self.env.company.id})
        return True

    @api.model
    def algharb_source_add(self, name):
        """A new device or system; returns its secret, shown only now."""
        self._algharb_check_manager()
        self._algharb_require(DEVICES)
        name = (name or "").strip()[:100]
        if not name:
            raise UserError(self.env._("Enter a name."))
        source = self.env["algharb.attendance.source"].sudo().create({"name": name, "company_id": self.env.company.id})
        return {"token": source._algharb_new_token(), "name": name}

    @api.model
    def algharb_archive(self, kind, record_id):
        self._algharb_check_manager()
        if kind not in ("site", "schedule", "source"):
            raise UserError(self.env._("This record was not found."))
        record = self._algharb_get(f"algharb.attendance.{kind}", record_id)
        record.write({"active": False, **({"is_default": False} if kind == "schedule" else {})})
        return True
