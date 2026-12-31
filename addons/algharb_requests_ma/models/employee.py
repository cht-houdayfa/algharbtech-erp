import datetime

from odoo.tools.translate import LazyTranslate
from odoo import api, fields, models

from odoo.addons.algharb_payroll_ma.lib.ma_payroll import annual_leave_days, seniority_years

from ..lib.ma_leave import FIXED_HOLIDAYS, accrual_start, accrued

_lt = LazyTranslate(__name__)
HOLIDAY_NAMES = {
    (1, 1): _lt("New Year's Day"),
    (1, 11): _lt("Independence Manifesto Day"),
    (1, 14): _lt("Amazigh New Year"),
    (5, 1): _lt("Labour Day"),
    (7, 30): _lt("Throne Day"),
    (8, 14): _lt("Oued Ed-Dahab Allegiance Day"),
    (8, 20): _lt("Revolution of the King and the People"),
    (8, 21): _lt("Youth Day"),
    (10, 31): _lt("Unity Day"),
    (11, 6): _lt("Green March"),
    (11, 18): _lt("Independence Day"),
}


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    algharb_account_own = fields.Boolean(
        string="Account Made For Self-service", groups="hr.group_hr_user", copy=False)
    algharb_leave_opening = fields.Float(string="Leave Balance Brought Forward", groups="hr.group_hr_user", copy=False)
    algharb_leave_opening_date = fields.Date(string="Balance Date", groups="hr.group_hr_user", copy=False)

    def _algharb_leave_balance(self, on=None):
        """{"balance", "accrued", "opening", "taken", "pending", "since", "annual"} in working days."""
        self.ensure_one()
        return self._algharb_leave_balances(on)[self.id]

    def _algharb_leave_balances(self, on=None):
        """{employee id: balance}, reading the leaves and requests of all of them at once."""
        today = on or fields.Date.context_today(self)
        employees = self.sudo()
        starts = {e.id: (e._algharb_seniority_start(),) for e in employees}
        for employee in employees:
            hired = starts[employee.id][0]
            starts[employee.id] = (hired, accrual_start(hired, employee.algharb_leave_opening_date, today))
        leaves, pending = {}, {}
        since_all = [since for _hired, since in starts.values() if since]
        if since_all:
            for leave in self.env["hr.leave"].sudo().search([
                    ("employee_id", "in", employees.ids), ("state", "=", "validate"),
                    ("holiday_status_id.algharb_annual", "=", True), ("request_date_from", ">=", min(since_all))]):
                leaves.setdefault(leave.employee_id.id, []).append(leave)
        for request in self.env["algharb.request"].sudo().search([
                ("employee_id", "in", employees.ids), ("state", "in", ("pending", "returned")),
                ("type_id.code", "=", "leave_annual")]):
            pending[request.employee_id.id] = pending.get(request.employee_id.id, 0) + request.days
        out = {}
        for employee in employees:
            hired, since = starts[employee.id]

            def yearly(day):
                minor = bool(employee.birthday) and seniority_years(employee.birthday, day) < 18
                return annual_leave_days(seniority_years(hired, day), minor)

            earned = accrued(since, today, yearly) if since else 0.0
            opening = employee.algharb_leave_opening if employee.algharb_leave_opening_date else 0.0
            taken = sum(leave.number_of_days for leave in leaves.get(employee.id, [])
                        if since and leave.request_date_from >= since)
            out[employee.id] = {
                "balance": round(opening + earned - taken, 2), "accrued": earned, "opening": opening,
                "taken": taken, "pending": pending.get(employee.id, 0), "since":
                fields.Date.to_string(since) if since else None, "annual": float(yearly(today))}
        return out

    def write(self, vals):
        result = super().write(vals)
        if "active" in vals and not vals["active"]:
            # Someone who left: their requests stop, and the account made for self-service closes.
            for employee in self.sudo().with_context(active_test=False):
                for request in self.env["algharb.request"].sudo().search(
                        [("employee_id", "=", employee.id), ("state", "in", ("pending", "returned"))]):
                    request._algharb_cancel()
                if employee.algharb_account_own and employee.algharb_account_id:
                    employee.algharb_account_id.active = False
                    employee.algharb_account_id.api_key_ids.unlink()
        return result


class ResUsers(models.Model):
    _inherit = "res.users"

    def _algharb_frontend_area(self):
        """An account made only for self-service lands on the employee's page."""
        area = super()._algharb_frontend_area()
        if area in (None, "parent") and self.env["hr.employee"].sudo().search_count(
                [("algharb_account_id", "=", self.id), ("algharb_account_own", "=", True)]):
            return "me"
        return area

    def _algharb_is_absent(self):
        self.ensure_one()
        today = fields.Date.context_today(self)
        employees = self.env["hr.employee"].sudo().search(
            ["|", ("user_id", "=", self.id), ("algharb_account_id", "=", self.id)])
        if employees and self.env["hr.leave"].sudo().search_count([
                ("employee_id", "in", employees.ids), ("state", "=", "validate"),
                ("request_date_from", "<=", today), ("request_date_to", ">=", today)]):
            return True
        return super()._algharb_is_absent()


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_advance_max_salaries = fields.Float(
        string="Largest Salary Advance (monthly salaries)", default=1.0,
        help="How much an employee may ask for, as a number of monthly base salaries.")
    algharb_weekly_rest = fields.Selection(
        [("4", "Friday"), ("5", "Saturday"), ("6", "Sunday")], string="Weekly Rest Day", default="6", required=True,
        help="Overtime on this day, like on a public holiday, is paid at the rest-day rates.")

    def _algharb_load_fixed_holidays(self, year):
        """Records the fixed-date public holidays of a year as company-wide days off, once."""
        Days = self.env["resource.calendar.leaves"].sudo()
        for company in self:
            for month, day in FIXED_HOLIDAYS:
                date = datetime.date(year, month, day)
                start = datetime.datetime.combine(date, datetime.time(0, 0))
                end = datetime.datetime.combine(date, datetime.time(22, 59))
                if not Days.search_count([("company_id", "=", company.id), ("resource_id", "=", False),
                                          ("date_from", "<=", end), ("date_to", ">=", start)]):
                    english = self.with_context(lang="en_US").env._(HOLIDAY_NAMES[(month, day)])
                    Days.create({"name": english, "company_id": company.id,
                                 "calendar_id": False, "date_from": start, "date_to": end})
