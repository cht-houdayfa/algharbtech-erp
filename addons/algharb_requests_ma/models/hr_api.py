import datetime
import re
from urllib.parse import urlencode

from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_workflow_ma.models.chain import APPROVERS
from .employee import HOLIDAY_NAMES

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def phone_login(phone):
    """A Moroccan mobile number as a login: 0XXXXXXXXX (+212 / 00212 accepted); None if it is not one."""
    digits = re.sub(r"[\s.\-()]", "", phone or "")
    digits = re.sub(r"^(\+|00)212", "0", digits)
    return digits if re.fullmatch(r"0[5-7]\d{8}", digits) else None


class AlgharbSelfHr(models.AbstractModel):
    """What human resources set up: employees' accounts and balances, approval chains, public holidays."""
    _inherit = "algharb.self"

    def _algharb_employee(self, employee_id):
        employee = self.env["hr.employee"].sudo().search(
            [("id", "=", int(employee_id)), ("company_id", "=", self.env.company.id)])
        if not employee:
            raise UserError(self.env._("Unknown employee."))
        return employee

    def _algharb_employee_row(self, employee, balance=None):
        user = employee._algharb_user()
        state = "none" if not user else "active" if user.login_date else "invited"
        balance = balance or employee._algharb_leave_balance()
        return {"id": employee.id, "name": employee.name, "job": employee.job_title or "",
                "manager_id": employee.parent_id.id or False, "manager": employee.parent_id.name or "",
                "phone": employee.mobile_phone or employee.work_phone or "", "email": employee.work_email or "",
                "state": state, "staff": bool(employee.user_id), "login": user.login if user else "",
                "balance": balance["balance"], "since": balance["since"], "hired":
                fields.Date.to_string(employee._algharb_seniority_start()) or None}

    def _algharb_account_states(self, employees):
        """{employee id: "none" | "invited" | "active"}, read for all of them at once."""
        accounts = {e.id: e.user_id or e.algharb_account_id for e in employees.sudo()}
        users = self.env["res.users"].sudo().browse({u.id for u in accounts.values() if u})
        signed_in = {u.id for u in users if u.active and u.login_date}
        working = {u.id for u in users if u.active}
        return {e: "active" if u.id in signed_in else "invited" if u.id in working else "none"
                for e, u in accounts.items()}

    @api.model
    def algharb_hr_employees(self, q="", department_id=False, account="", page=1, limit=50):
        """A page of the company's employees, searched by name or job, by department and by account."""
        self._algharb_check_hr()
        Employee = self.env["hr.employee"].sudo()
        domain = [("company_id", "=", self.env.company.id)]
        q = (q or "").strip()[:100]
        if q:
            domain += ["|", ("name", "ilike", q), ("job_title", "ilike", q)]
        if department_id:
            domain.append(("department_id", "=", int(department_id)))
        limit = max(1, min(int(limit or 50), 200))
        ids = Employee.search(domain, order="name, id").ids
        if account in ("none", "invited", "active"):
            states = self._algharb_account_states(Employee.browse(ids))
            ids = [i for i in ids if states[i] == account]
        total = len(ids)
        page = max(1, min(int(page or 1), (total - 1) // limit + 1 if total else 1))
        employees = Employee.browse(ids[(page - 1) * limit:page * limit])
        balances = employees._algharb_leave_balances()
        departments = self.env["hr.department"].sudo().search(
            [("company_id", "in", [False, self.env.company.id])], order="name")
        return {"rows": [self._algharb_employee_row(e, balances[e.id]) for e in employees], "total": total,
                "page": page, "page_size": limit,
                "departments": [{"id": d.id, "name": d.name} for d in departments]}

    @api.model
    def algharb_hr_people(self, q="", exclude_id=False):
        """The first employees whose name matches, to choose a manager among many."""
        self._algharb_check_hr()
        found = self.env["hr.employee"].sudo().search(
            [("company_id", "=", self.env.company.id), ("id", "!=", int(exclude_id or 0)),
             ("name", "ilike", (q or "").strip()[:100])], order="name, id", limit=20)
        return [{"id": e.id, "name": e.name, "job": e.job_title or ""} for e in found]

    @api.model
    def algharb_hr_requests(self):
        self._algharb_check_hr()
        requests = self.env["algharb.request"].sudo().search([("company_id", "=", self.env.company.id)], limit=100)
        return [self._algharb_row(r) for r in requests]

    @api.model
    def algharb_hr_employee_save(self, employee_id, vals):
        """Manager, and the leave balance brought forward from before (a figure and its date)."""
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        vals = vals or {}
        data = {}
        if "manager_id" in vals:
            manager = self._algharb_employee(vals["manager_id"]) if vals["manager_id"] else employee.browse()
            walker = manager
            while walker:
                if walker == employee:
                    raise UserError(self.env._("Somebody cannot be, even indirectly, their own manager."))
                walker = walker.parent_id
            data["parent_id"] = manager.id or False
        if vals.get("opening_date"):
            date = fields.Date.to_date(vals["opening_date"])
            if date > fields.Date.context_today(self):
                raise UserError(self.env._("The date of the balance cannot be in the future."))
            opening = float(vals.get("opening") or 0)
            if not -60 <= opening <= 90:
                raise UserError(self.env._("Enter a balance between -60 and 90 days."))
            data.update(algharb_leave_opening=opening, algharb_leave_opening_date=date)
        if data:
            employee.write(data)
        return True

    @api.model
    def algharb_hr_invite(self, employee_id, lang="fr", link_base=""):
        """Gives the employee an account (login: work email, else mobile number) and a link to choose their password,
        valid 6 days, to send by WhatsApp or SMS. Someone who already has an account only needs to sign in."""
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        lang = lang if lang in LANGS else "fr"
        Users = self.env["res.users"].sudo().with_context(active_test=False)
        user = employee.user_id or employee.algharb_account_id
        if not user:
            email = (employee.work_email or "").strip().lower()
            phone = phone_login(employee.mobile_phone or employee.work_phone)
            login = email if EMAIL.match(email) else phone
            if not login:
                raise UserError(self.env._("Enter the employee's mobile number or email address first."))
            if Users.search_count([("login", "=ilike", login)]):
                raise UserError(self.env._("This mobile number or email address is already used by another account."))
            odoo_lang = LANGS[lang] if self.env["res.lang"]._lang_get(LANGS[lang]) else self.env.lang
            company = self.env.company
            user = Users.with_context(no_reset_password=True).create({
                "name": employee.name, "login": login, "email": email if EMAIL.match(email) else False,
                "lang": odoo_lang, "company_id": company.id, "company_ids": [(6, 0, [company.id])],
                "group_ids": [(6, 0, [self.env.ref("base.group_portal").id])]})
            employee.write({"algharb_account_id": user.id, "algharb_account_own": True})
        elif employee.algharb_account_own:
            user.sudo().active = True
        url = ""
        if not user.login_date and user.share:
            url = f"{link_base}/{lang}/invite?{urlencode({'token': user.partner_id._algharb_invite_token()})}"
        return {"url": url, "login": user.login, "employee": self._algharb_employee_row(employee)}

    # ---------------------------------------------------------------- chains

    @api.model
    def algharb_hr_types(self):
        self._algharb_check_hr()
        self.env["algharb.wf.type"]._algharb_ensure_types(self.env.company)
        types = self.env["algharb.wf.type"].sudo().with_context(active_test=False).search(
            [("company_id", "=", self.env.company.id)])
        users = self.env["res.users"].sudo().search(
            [("company_ids", "in", self.env.company.id), ("share", "=", False)], order="name")
        return {
            "types": [{
                "id": t.id, "code": t.code, "name": t.with_context(lang=self.env.lang).name, "active": t.active,
                "can_refuse": t.can_refuse,
                "steps": [{"kind": s.kind, "user_id": s.user_id.id or False, "min_days": s.min_days,
                           "min_amount": s.min_amount, "remind_hours": s.remind_hours}
                          for s in t.step_ids.sorted(lambda s: (s.sequence, s.id))],
            } for t in types],
            "users": [{"id": u.id, "name": u.name} for u in users],
            "can_edit": self.env.user.has_group("hr.group_hr_manager"),
            "advance_max_salaries": self.env.company.algharb_advance_max_salaries,
            "weekly_rest": self.env.company.algharb_weekly_rest,
        }

    @api.model
    def algharb_hr_type_save(self, type_id, steps, active=True):
        self._algharb_check_hr(manager=True)
        record = self.env["algharb.wf.type"].sudo().with_context(active_test=False).search(
            [("id", "=", int(type_id)), ("company_id", "=", self.env.company.id)])
        if not record:
            raise UserError(self.env._("Unknown request type."))
        kinds = dict(APPROVERS)
        if not steps or len(steps) > 6:
            raise UserError(self.env._("A chain has between one and six steps."))
        commands = [(5, 0, 0)]
        for index, step in enumerate(steps, 1):
            kind = step.get("kind")
            if kind not in kinds:
                raise UserError(self.env._("Unknown approver."))
            user = False
            if kind == "user":
                user = self.env["res.users"].sudo().search(
                    [("id", "=", int(step.get("user_id") or 0)), ("company_ids", "in", self.env.company.id),
                     ("share", "=", False)]).id
            commands.append((0, 0, {
                "sequence": index, "kind": kind, "user_id": user, "min_days": float(step.get("min_days") or 0),
                "min_amount": float(step.get("min_amount") or 0),
                "remind_hours": int(step.get("remind_hours") or 48)}))
        record.write({"step_ids": commands, "active": bool(active)})
        return True

    @api.model
    def algharb_hr_advance_limit(self, salaries):
        self._algharb_check_hr(manager=True)
        salaries = float(salaries or 0)
        if not 0 <= salaries <= 6:
            raise UserError(self.env._("Choose between 0 and 6 monthly salaries."))
        self.env.company.sudo().algharb_advance_max_salaries = salaries
        return True

    @api.model
    def algharb_hr_weekly_rest(self, day):
        self._algharb_check_hr(manager=True)
        if day not in ("4", "5", "6"):
            raise UserError(self.env._("Choose the weekly rest day."))
        self.env.company.sudo().algharb_weekly_rest = day
        return True

    # ---------------------------------------------------------------- public holidays

    @api.model
    def algharb_hr_holidays(self, year):
        self._algharb_check_hr()
        year = int(year)
        company = self.env.company
        company._algharb_load_fixed_holidays(year)
        days = self.env["resource.calendar.leaves"].sudo().search([
            ("company_id", "=", company.id), ("resource_id", "=", False),
            ("date_from", ">=", datetime.datetime(year, 1, 1)), ("date_from", "<", datetime.datetime(year + 1, 1, 1)),
        ], order="date_from")
        rows = []
        for day in days:
            # The fixed holidays are recorded once, in English: show them in the reader's language.
            name, known = day.name or "", HOLIDAY_NAMES.get((day.date_from.month, day.date_from.day))
            if known and name == self.with_context(lang="en_US").env._(known):
                name = self.env._(known)
            rows.append({"id": day.id, "name": name, "date": day.date_from.strftime("%Y-%m-%d")})
        return rows

    @api.model
    def algharb_hr_holiday_add(self, date, name):
        self._algharb_check_hr(manager=True)
        day = fields.Date.to_date(date or None)
        name = (name or "").strip()[:80]
        if not day or not name:
            raise UserError(self.env._("Enter the date and the name of the holiday."))
        self.env["resource.calendar.leaves"].sudo().create({
            "name": name, "company_id": self.env.company.id, "calendar_id": False,
            "date_from": datetime.datetime.combine(day, datetime.time(0, 0)),
            "date_to": datetime.datetime.combine(day, datetime.time(22, 59))})
        return True

    @api.model
    def algharb_hr_holiday_remove(self, holiday_id):
        self._algharb_check_hr(manager=True)
        self.env["resource.calendar.leaves"].sudo().search(
            [("id", "=", int(holiday_id)), ("company_id", "=", self.env.company.id),
             ("resource_id", "=", False)]).unlink()
        return True
