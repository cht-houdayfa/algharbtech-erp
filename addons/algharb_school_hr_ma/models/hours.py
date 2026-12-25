"""Teachers paid by the hour: the hours of a month come from the timetable, the director corrects and approves them.
A salaried teacher's amount goes to their payslip; an outside teacher gets a fee statement with a withholding."""
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from odoo.addons.algharb_school_ma.lib.school import format_time
from odoo.addons.algharb_school_ma.models.cover import days_between
from odoo.addons.algharb_school_ma.models.school_api import _date, _ds

MANAGER = "algharb_school_ma.group_school_manager"
PAY_MODES = [("monthly", "Monthly Salary"), ("hourly", "Employee Paid by the Hour"), ("fees", "Outside Teacher (Fees)")]
KINDS = [("lesson", "Lesson"), ("missed", "Missed (Absent)"), ("cover", "Substitution"), ("extra", "Added by Hand")]
MAX_RATE = 10000.0
MAX_EXTRA_HOURS = 12.0


def _number(env, value, label, low, high):
    try:
        number = round(float(str(value).replace(",", ".").strip() or 0), 2)
    except ValueError:
        number = None
    if number is None or not low <= number <= high:
        raise UserError(env._("%(label)s must be between %(low)s and %(high)s.", label=label, low=low, high=high))
    return number


class ResCompany(models.Model):
    _inherit = "res.company"

    # -1: not set yet. The school enters the rate its accountant gives it.
    algharb_teacher_ir_rate = fields.Float(string="Withholding on Outside Teachers' Fees (%)", default=-1.0, groups=MANAGER)


class AlgharbSchoolTeacher(models.Model):
    _inherit = "algharb.school.teacher"

    pay_mode = fields.Selection(PAY_MODES, string="Pay", required=True, default="monthly", groups=MANAGER)
    hourly_rate = fields.Float(string="Rate per Hour", digits=(12, 2), groups=MANAGER)


class AlgharbSchoolHours(models.Model):
    _name = "algharb.school.hours"
    _description = "Teacher's Hours of a Month"
    _order = "month desc, teacher_id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", required=True, ondelete="restrict", index=True)
    month = fields.Date(string="Month", required=True, index=True)
    until = fields.Date(string="Counted Until")
    state = fields.Selection([("draft", "Draft"), ("approved", "Approved")], default="draft", required=True)
    mode = fields.Selection(PAY_MODES, string="Pay", required=True)
    rate = fields.Monetary(string="Rate per Hour")
    ir_rate = fields.Float(string="Withholding (%)", default=-1.0)
    line_ids = fields.One2many("algharb.school.hours.line", "statement_id", string="Lessons")
    hours = fields.Float(string="Hours", compute="_compute_totals", store=True)
    amount = fields.Monetary(string="Amount", compute="_compute_totals", store=True)
    ir_amount = fields.Monetary(string="Withholding", compute="_compute_totals", store=True)
    net = fields.Monetary(string="Net to Pay", compute="_compute_totals", store=True)
    payslip_id = fields.Many2one("algharb.payslip", string="Payslip", ondelete="set null", index=True, copy=False)

    _teacher_month_uniq = models.Constraint("UNIQUE(teacher_id, month)", "This teacher already has the hours of this month.")

    @api.depends("line_ids.hours", "line_ids.counted", "rate", "ir_rate", "mode")
    def _compute_totals(self):
        for s in self:
            s.hours = round(sum(s.line_ids.filtered("counted").mapped("hours")), 2)
            s.amount = s.currency_id.round(s.hours * s.rate)
            withheld = s.mode == "fees" and s.ir_rate > 0
            s.ir_amount = s.currency_id.round(s.amount * s.ir_rate / 100) if withheld else 0.0
            s.net = s.amount - s.ir_amount

    def _last_day(self):
        self.ensure_one()
        return (self.month.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)

    def _taught(self, until):
        """[(kind, day, lesson)] of the month up to a day: the teacher's own timetable without the closed days (the
        lessons they were away for are marked missed), plus the lessons they took for someone else."""
        self.ensure_one()
        teacher = self.teacher_id.sudo()
        Year = self.env["algharb.school.year"].sudo().with_company(self.company_id)
        Calendar = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)
        covers = self.env["algharb.school.cover"].sudo().search(
            [("substitute_id", "=", teacher.id), ("state", "=", "covered"), ("date", ">=", self.month), ("date", "<=", until)])
        levels = teacher.slot_ids.class_id.level_id | covers.class_id.level_id
        closed = {level.id: Calendar._algharb_closed_days(self.month, until, level) for level in levels}
        absences = self.env["algharb.school.teacher.absence"].sudo().search(
            [("teacher_id", "=", teacher.id), ("date_from", "<=", until), ("date_to", ">=", self.month)])
        out = []
        for day in days_between(self.month, until):
            year = Year._current(day)
            if not year or not year.date_start <= day <= year.date_end:
                continue
            for slot in teacher.slot_ids.filtered(lambda s, y=year, d=day: s.year_id == y and s.weekday == str(d.weekday())):
                if day in closed.get(slot.class_id.level_id.id, {}):
                    continue
                away = any(a.date_from <= day <= a.date_to and a._hits_hours(slot.start, slot.end) for a in absences)
                out.append(("missed" if away else "lesson", day, slot))
        out += [("cover", c.date, c.slot_id) for c in covers if c.date not in closed.get(c.class_id.level_id.id, {})]
        return out

    def _refresh(self):
        """Brings a draft up to date with the timetable. Lines the director ticked or unticked stay as they are, and
        so do the hours added by hand."""
        today = fields.Date.context_today(self)
        for s in self.filtered(lambda s: s.state == "draft"):
            teacher = s.teacher_id.sudo()
            until = min(s._last_day(), today)
            key = lambda kind, day, start, end, klass: (kind, day, round(start, 2), round(end, 2), klass)  # noqa: E731
            have = {key(l.kind, l.date, l.start, l.end, l.class_name): l for l in s.line_ids if l.kind != "extra"}
            new = []
            for kind, day, slot in s._taught(until):
                if have.pop(key(kind, day, slot.start, slot.end, slot.class_id.name), None) is None:
                    new.append({"statement_id": s.id, "kind": kind, "date": day, "start": slot.start, "end": slot.end,
                                "hours": round(slot.end - slot.start, 2), "counted": kind != "missed",
                                "class_name": slot.class_id.name, "subject_name": slot.subject_id.name})
            self.env["algharb.school.hours.line"].browse([l.id for l in have.values()]).unlink()
            self.env["algharb.school.hours.line"].create(new)
            s.write({"until": until, "mode": teacher.pay_mode, "rate": teacher.hourly_rate,
                     "ir_rate": s.company_id.sudo().algharb_teacher_ir_rate})

    def _check_draft(self):
        if any(s.state != "draft" for s in self):
            raise UserError(self.env._("These hours are approved. Reopen them to change them."))

    def _to_payslip(self):
        """Puts the amount on the teacher's payslip of the month (created as a draft when there is none)."""
        self.ensure_one()
        employee = self.teacher_id.sudo().employee_id
        if not employee:
            raise UserError(self.env._("This teacher has no employee file."))
        Slip = self.env["algharb.payslip"]
        slip = self.payslip_id or Slip.search([("employee_id", "=", employee.id), ("date_from", "=", self.month)], limit=1)
        if slip.state == "done":
            raise UserError(self.env._("The payslip of this month is already validated."))
        # A proposal for the CNSS: the days the teacher taught. The director can change it on the payslip.
        days = min(len(set(self.line_ids.filtered("counted").mapped("date"))), 26)
        if slip:
            slip.write({"base_salary": self.amount, "cnss_days": days})
        else:
            slip = Slip.create({"employee_id": employee.id, "company_id": self.company_id.id, "date_from": self.month,
                                "date_to": self._last_day(), "base_salary": self.amount, "cnss_days": days})
        self.payslip_id = slip


class AlgharbSchoolHoursLine(models.Model):
    _name = "algharb.school.hours.line"
    _description = "Lesson Counted for Pay"
    _order = "date, start, id"

    statement_id = fields.Many2one("algharb.school.hours", required=True, ondelete="cascade", index=True)
    kind = fields.Selection(KINDS, string="Kind", required=True)
    date = fields.Date(string="Date", required=True)
    start = fields.Float(string="Start")
    end = fields.Float(string="End")
    hours = fields.Float(string="Hours", required=True)
    counted = fields.Boolean(string="Paid", default=True)
    class_name = fields.Char(string="Class")
    subject_name = fields.Char(string="Subject")
    note = fields.Char(string="Note")


class AlgharbPayslip(models.Model):
    _inherit = "algharb.payslip"

    def action_validate(self):
        waiting = self.env["algharb.school.hours"].sudo().search_count(
            [("payslip_id", "in", self.ids), ("state", "=", "draft")])
        if waiting:
            raise UserError(self.env._("Approve the teacher's hours of this month first."))
        return super().action_validate()


class AlgharbStudent(models.Model):
    """Web frontend API: what teachers paid by the hour are owed. The director only."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_pay_check(self):
        if not self.env.user.has_group(MANAGER):
            raise AccessError(self.env._("Only the school's director can see teachers' pay."))

    @api.model
    def _algharb_pay_month(self, value):
        day = _date(self.env, f"{value}-01" if value else None, self.env._("The month"))
        today = fields.Date.context_today(self)
        month = day or today.replace(day=1)
        if month > today:
            raise UserError(self.env._("This month has not started yet."))
        return month

    @api.model
    def _algharb_statement(self, statement_id):
        statement = self.env["algharb.school.hours"].browse(int(statement_id or 0)).exists()
        if not statement or statement.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        return statement

    @api.model
    def _algharb_statement_get(self, teacher, month):
        """The month's statement of a teacher, up to date; None for a teacher on a monthly salary without one."""
        Hours = self.env["algharb.school.hours"]
        statement = Hours.search([("teacher_id", "=", teacher.id), ("month", "=", month)], limit=1)
        if statement.state == "approved":
            return statement
        if teacher.pay_mode == "monthly":
            return None
        if not statement:
            statement = Hours.create({"teacher_id": teacher.id, "month": month, "company_id": self.env.company.id,
                                      "mode": teacher.pay_mode})
        statement._refresh()
        return statement

    @api.model
    def _algharb_statement_row(self, s):
        return {"id": s.id, "teacher_id": s.teacher_id.id, "name": s.teacher_id.name, "month": s.month.strftime("%Y-%m"),
                "until": _ds(s.until), "state": s.state, "mode": s.mode, "rate": s.rate, "hours": s.hours,
                "amount": s.amount, "ir_rate": s.ir_rate if s.mode == "fees" and s.ir_rate >= 0 else None,
                "ir_amount": s.ir_amount, "net": s.net, "currency": s.currency_id.name, "payslip_id": s.payslip_id.id or False}

    @api.model
    def _algharb_statement_detail(self, s):
        lines = [{"id": l.id, "kind": l.kind, "date": _ds(l.date), "start": format_time(l.start) if l.kind != "extra" else "",
                  "end": format_time(l.end) if l.kind != "extra" else "", "hours": l.hours, "counted": l.counted,
                  "class_name": l.class_name or "", "subject_name": l.subject_name or "", "note": l.note or ""}
                 for l in s.line_ids.sorted(lambda l: (l.date, l.start, l.id))]
        return {**self._algharb_statement_row(s), "lines": lines}

    @api.model
    def algharb_school_teacher_pay_enabled(self):
        """Whether this user gets the teachers' pay screens (this module installed, and a director)."""
        return self.env.user.has_group(MANAGER)

    @api.model
    def algharb_school_teacher_pay(self, teacher_id):
        self._algharb_pay_check()
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        return {"mode": teacher.pay_mode, "rate": teacher.hourly_rate}

    @api.model
    def algharb_school_teacher_pay_save(self, teacher_id, mode, rate=0):
        self._algharb_pay_check()
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        if mode not in dict(PAY_MODES):
            raise UserError(self.env._("Choose how this teacher is paid."))
        rate = 0.0 if mode == "monthly" else _number(self.env, rate, self.env._("The rate per hour"), 1, MAX_RATE)
        teacher.write({"pay_mode": mode, "hourly_rate": rate})
        if mode == "monthly":
            self.env["algharb.school.hours"].search(
                [("teacher_id", "=", teacher.id), ("state", "=", "draft"), ("payslip_id", "=", False)]).unlink()
        return self.algharb_school_teacher_pay(teacher.id)

    @api.model
    def algharb_school_hours(self, month=None):
        """The month's hours of every teacher paid by the hour."""
        self._algharb_pay_check()
        month = self._algharb_pay_month(month)
        company = self.env.company
        teachers = self.env["algharb.school.teacher"].search(
            [("company_id", "=", company.id), ("pay_mode", "!=", "monthly")], order="name")
        teachers |= self.env["algharb.school.hours"].search(
            [("company_id", "=", company.id), ("month", "=", month), ("state", "=", "approved")]).teacher_id
        statements = [self._algharb_statement_get(t, month) for t in teachers.sorted("name")]
        rate = company.sudo().algharb_teacher_ir_rate
        return {"month": month.strftime("%Y-%m"), "ir_rate": rate if rate >= 0 else None,
                "rows": [self._algharb_statement_row(s) for s in statements if s]}

    @api.model
    def algharb_school_hours_rate_save(self, rate):
        self._algharb_pay_check()
        self.env.company.sudo().algharb_teacher_ir_rate = _number(
            self.env, rate, self.env._("The withholding rate"), 0, 45)
        return self.env.company.sudo().algharb_teacher_ir_rate

    @api.model
    def algharb_school_hours_detail(self, teacher_id, month=None):
        self._algharb_pay_check()
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        statement = self._algharb_statement_get(teacher, self._algharb_pay_month(month))
        if not statement:
            raise UserError(self.env._("This teacher is paid a monthly salary."))
        return self._algharb_statement_detail(statement)

    @api.model
    def algharb_school_hours_line(self, statement_id, line_id, counted):
        """Pays or leaves out one lesson."""
        self._algharb_pay_check()
        s = self._algharb_statement(statement_id)
        s._check_draft()
        line = s.line_ids.filtered(lambda l: l.id == int(line_id or 0))
        if not line:
            raise UserError(self.env._("This record no longer exists."))
        line.counted = bool(counted)
        return self._algharb_statement_detail(s)

    @api.model
    def algharb_school_hours_extra(self, statement_id, date, hours, note=""):
        self._algharb_pay_check()
        s = self._algharb_statement(statement_id)
        s._check_draft()
        day = _date(self.env, date, self.env._("The date"), required=True)
        if not s.month <= day <= s._last_day():
            raise UserError(self.env._("Choose a date in the month of these hours."))
        hours = _number(self.env, hours, self.env._("The number of hours"), 0.25, MAX_EXTRA_HOURS)
        self.env["algharb.school.hours.line"].create(
            {"statement_id": s.id, "kind": "extra", "date": day, "hours": hours, "note": str(note or "").strip()[:200]})
        return self._algharb_statement_detail(s)

    @api.model
    def algharb_school_hours_line_delete(self, statement_id, line_id):
        """Removes hours added by hand (lessons of the timetable are unticked instead)."""
        self._algharb_pay_check()
        s = self._algharb_statement(statement_id)
        s._check_draft()
        s.line_ids.filtered(lambda l: l.id == int(line_id or 0) and l.kind == "extra").unlink()
        return self._algharb_statement_detail(s)

    @api.model
    def algharb_school_hours_approve(self, statement_id):
        self._algharb_pay_check()
        s = self._algharb_statement(statement_id)
        s._check_draft()
        s._refresh()
        if s.rate <= 0 or s.hours <= 0:
            raise UserError(self.env._("There are no hours to pay, or the rate per hour is missing."))
        if s.mode == "fees" and s.ir_rate < 0:
            raise UserError(self.env._("Set the withholding rate on outside teachers' fees first."))
        if s.mode == "hourly":
            s._to_payslip()
        s.state = "approved"
        return self._algharb_statement_detail(s)

    @api.model
    def algharb_school_hours_reopen(self, statement_id):
        self._algharb_pay_check()
        s = self._algharb_statement(statement_id)
        if s.payslip_id.state == "done":
            raise UserError(self.env._("The payslip of this month is already validated."))
        s.state = "draft"
        s._refresh()
        return self._algharb_statement_detail(s)
