import datetime

from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_payroll_ma.lib.ma_payroll import (
    compute_payslip, installment_due, loan_ceiling, monthly_installment)

from ..lib.ma_leave import BIRTH_DAYS, CERTIFICATE_AFTER, MATERNITY_DAYS, SPECIAL
from ..lib.ma_overtime import overtime_split

# The request types every company starts with: code -> (name, steps, can be refused). Steps are approver kinds; a
# pair (kind, amount) applies only above that amount.
DEFAULT_TYPES = [
    ("leave_annual", "Annual leave", ["manager", "hr"], True),
    ("leave_special", "Family event leave", ["manager", "hr"], False),
    ("leave_birth", "Birth leave", ["hr"], False),
    ("leave_maternity", "Maternity leave", ["hr"], False),
    ("leave_sick", "Sickness leave", ["hr"], False),
    ("leave_unpaid", "Unpaid leave", ["manager", "hr", "director"], True),
    ("cert_work", "Work certificate", ["hr"], False),
    ("cert_salary", "Salary certificate", ["hr"], False),
    ("advance", "Salary advance", ["manager", "hr", ("director", 3000)], True),
    ("loan", "Loan", ["manager", "hr", ("director", 3000)], True),
    ("expense", "Expense claim", ["manager", "accounting"], True),
    ("overtime", "Overtime", ["manager", "hr"], True),
]
LEAVE_CODES = [code for code, *_rest in DEFAULT_TYPES if code.startswith("leave_")]
MONEY_CODES = ("advance", "loan")
MAX_MONTHS = {"advance": 6, "loan": 60}
EXPENSE_CATEGORIES = [("transport", "Transport"), ("meals", "Meals"), ("lodging", "Lodging"),
                      ("supplies", "Supplies"), ("phone", "Phone and internet"), ("other", "Other")]
MAX_LINES = 10
MAX_OVERTIME = 12
MAX_FILE = 5 * 1024 * 1024
FILE_STARTS = (b"%PDF-", b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")


class AlgharbRequestType(models.Model):
    _inherit = "algharb.wf.type"

    @api.model
    def _algharb_ensure_types(self, company):
        """Creates the company's standard request types that are missing, named in every installed language."""
        have = set(self.sudo().with_context(active_test=False).search([("company_id", "=", company.id)]).mapped("code"))
        langs = [code for code, _name in self.env["res.lang"].get_installed()]
        for sequence, (code, name, steps, can_refuse) in enumerate(DEFAULT_TYPES, 1):
            if code in have:
                continue
            record = self.sudo().with_context(lang="en_US").create({
                "name": name, "code": code, "company_id": company.id, "sequence": sequence, "can_refuse": can_refuse,
                "step_ids": [(0, 0, {"sequence": i, "kind": step[0], "min_amount": step[1]})
                             for i, step in enumerate((s if isinstance(s, tuple) else (s, 0) for s in steps), 1)]})
            for lang in langs:
                if lang != "en_US":
                    record.with_context(lang=lang).name = self.with_context(lang=lang)._algharb_type_label(code)

    def _algharb_type_label(self, code):
        return {
            "leave_annual": self.env._("Annual leave"), "leave_special": self.env._("Family event leave"),
            "leave_birth": self.env._("Birth leave"), "leave_maternity": self.env._("Maternity leave"),
            "leave_sick": self.env._("Sickness leave"), "leave_unpaid": self.env._("Unpaid leave"),
            "cert_work": self.env._("Work certificate"), "cert_salary": self.env._("Salary certificate"),
            "advance": self.env._("Salary advance"), "loan": self.env._("Loan"),
            "expense": self.env._("Expense claim"), "overtime": self.env._("Overtime"),
        }[code]


class AlgharbRequest(models.Model):
    _inherit = "algharb.request"

    date_from = fields.Date(string="From")
    date_to = fields.Date(string="To")
    event = fields.Selection(
        [("marriage", "Own marriage"), ("child_marriage", "Marriage of a child"),
         ("death_close", "Death of spouse, child, grandchild or parent"),
         ("death_relative", "Death of a brother, sister or in-law"), ("circumcision", "Circumcision of a child"),
         ("surgery", "Surgery of spouse or dependent child")], string="Event")
    certificate_lang = fields.Selection([("ar", "Arabic"), ("fr", "French"), ("en", "English")], string="Language")
    attachment = fields.Binary(string="Supporting Document", attachment=True)
    attachment_name = fields.Char(string="File Name")
    leave_id = fields.Many2one("hr.leave", string="Time Off", ondelete="set null", copy=False)
    months = fields.Integer(string="Repaid Over (months)")
    advance_id = fields.Many2one("algharb.salary.advance", string="Advance", ondelete="set null", copy=False)
    expense_ids = fields.One2many("algharb.request.expense", "request_id", string="Expenses")
    claim_id = fields.Many2one("algharb.expense.claim", string="Reimbursement", ondelete="set null", copy=False)
    hour_from = fields.Float(string="From (hour)")
    hour_to = fields.Float(string="To (hour)")
    hours = fields.Float(string="Hours")
    overtime_id = fields.Many2one("algharb.overtime.entry", string="Paid Overtime", ondelete="set null", copy=False)

    def _algharb_working_days(self, employee, date_from, date_to, code):
        """Working days of the period by the employee's own schedule, holidays left out (calendar days for
        maternity, fourteen weeks)."""
        if code == "leave_maternity":
            return float((date_to - date_from).days + 1)
        leave = self.env["hr.leave"].sudo().new({
            "employee_id": employee.id, "holiday_status_id": self._algharb_leave_type(code).id,
            "request_date_from": date_from, "request_date_to": date_to})
        return float(leave.number_of_days)

    def _algharb_leave_type(self, code):
        return self.env.ref(f"algharb_requests_ma.{code}").sudo()

    @api.model
    def _algharb_read_file(self, content, name):
        """A PDF or photo of at most 5 MB, as base64 (checked on its first bytes, not on its name)."""
        import base64
        try:
            data = base64.b64decode(content or "", validate=True)
        except ValueError as e:
            raise UserError(self.env._("The file cannot be read.")) from e
        if not data:
            return {}
        if len(data) > MAX_FILE:
            raise UserError(self.env._("The file is larger than 5 MB."))
        if not data.startswith(FILE_STARTS):
            raise UserError(self.env._("Attach a PDF or a photo (JPG or PNG)."))
        return {"attachment": content, "attachment_name": (name or "document")[-80:]}

    @api.model
    def _algharb_values(self, employee, request_type, vals, existing=None):
        """Checks what the employee filled in for this type and returns the request's values."""
        code = request_type.code
        out = {"note": (vals.get("note") or "").strip()[:1000] or False, "date_from": False, "date_to": False,
               "days": 0.0, "event": False, "certificate_lang": False, "amount": 0.0, "months": 0,
               "hour_from": 0.0, "hour_to": 0.0, "hours": 0.0}
        out.update(self._algharb_read_file(vals.get("file"), vals.get("file_name")))
        if code.startswith("cert_"):
            out["certificate_lang"] = vals.get("lang") if vals.get("lang") in ("ar", "fr", "en") else "fr"
            return out
        if code in MONEY_CODES:
            try:
                amount, months = round(float(vals.get("amount") or 0), 2), int(vals.get("months") or 1)
            except (TypeError, ValueError, OverflowError) as e:
                raise UserError(self.env._("Enter the amount and the number of months.")) from e
            self._algharb_check_money(employee, code, amount, months, existing)
            out.update(amount=amount, months=months)
            return out
        if code == "expense":
            commands = self._algharb_expense_lines(vals.get("lines"), existing)
            out.update(expense_ids=commands, amount=round(sum(c[2]["amount"] for c in commands if c[0] != 2), 2))
            return out
        if code == "overtime":
            out.update(self._algharb_overtime_values(employee, vals, existing))
            return out
        date_from = fields.Date.to_date(vals.get("date_from") or None)
        date_to = fields.Date.to_date(vals.get("date_to") or None) or date_from
        if not date_from:
            raise UserError(self.env._("Choose the dates."))
        if date_to < date_from:
            raise UserError(self.env._("The end date is before the start date."))
        if (date_to - date_from).days > 366:
            raise UserError(self.env._("A request cannot cover more than a year."))
        days = self._algharb_working_days(employee, date_from, date_to, code)
        if days <= 0:
            raise UserError(self.env._("There is no working day in this period."))
        others = self.sudo().search([
            ("employee_id", "=", employee.id), ("state", "in", ("pending", "returned", "approved")),
            ("type_id.code", "in", LEAVE_CODES), ("date_from", "<=", date_to), ("date_to", ">=", date_from),
            ("id", "!=", existing.id if existing else 0)])
        if others or self.env["hr.leave"].sudo().search_count([
                ("employee_id", "=", employee.id), ("state", "not in", ("refuse", "cancel")),
                ("request_date_from", "<=", date_to), ("request_date_to", ">=", date_from)]):
            raise UserError(self.env._("These dates overlap another leave or request of yours."))
        if code == "leave_annual":
            balance = employee._algharb_leave_balance()
            free = balance["balance"] - balance["pending"] + (existing.days if existing else 0)
            if days > free:
                raise UserError(self.env._(
                    "Your balance allows %(free)s days and this asks for %(days)s. If the balance looks wrong, "
                    "ask human resources.", free=round(max(free, 0), 2), days=days))
        if code == "leave_special":
            event = vals.get("event")
            if event not in SPECIAL:
                raise UserError(self.env._("Choose the family event."))
            if days > SPECIAL[event]:
                raise UserError(self.env._("The law grants %s working days for this event.", SPECIAL[event]))
            out["event"] = event
        if code == "leave_birth" and days > BIRTH_DAYS:
            raise UserError(self.env._("Birth leave is %s days.", BIRTH_DAYS))
        if code == "leave_maternity" and days > MATERNITY_DAYS + 56:
            raise UserError(self.env._("Maternity leave, even extended for medical reasons, is shorter than this."))
        if code == "leave_sick" and days > CERTIFICATE_AFTER and not (out.get("attachment") or (
                existing and existing.attachment)):
            raise UserError(self.env._("Attach the medical certificate: it is required above %s days.",
                                       CERTIFICATE_AFTER))
        out.update(date_from=date_from, date_to=date_to, days=days)
        return out

    # ---------------------------------------------------------------- overtime

    @api.model
    def _algharb_hour(self, text):
        try:
            hours, minutes = str(text or "").split(":")[:2]
            value = int(hours) + int(minutes) / 60
            if not (0 <= int(hours) < 24 and 0 <= int(minutes) < 60):
                raise ValueError
        except ValueError as e:
            raise UserError(self.env._("Enter the day and the hours.")) from e
        return value

    @api.model
    def _algharb_overtime_values(self, employee, vals, existing=None):
        day = fields.Date.to_date(vals.get("date_from") or None)
        if not day:
            raise UserError(self.env._("Enter the day and the hours."))
        start, stop = self._algharb_hour(vals.get("hour_from")), self._algharb_hour(vals.get("hour_to"))
        length = (stop - start) % 24
        if not 0 < length <= MAX_OVERTIME:
            raise UserError(self.env._("Overtime lasts at most %s hours at a time.", MAX_OVERTIME))
        today = fields.Date.context_today(self)
        if not today - datetime.timedelta(days=62) <= day <= today + datetime.timedelta(days=62):
            raise UserError(self.env._("Ask for overtime within two months before or after the day."))
        # Stretches as hours from the day before, to see one that runs past midnight.
        span = lambda on, a, b: ((on - day).days * 24 + a, (on - day).days * 24 + a + (b - a) % 24)
        others = self.sudo().search([
            ("employee_id", "=", employee.id), ("state", "in", ("pending", "returned", "approved")),
            ("type_id.code", "=", "overtime"), ("id", "!=", existing.id if existing else 0),
            ("date_from", ">=", day - datetime.timedelta(days=1)),
            ("date_from", "<=", day + datetime.timedelta(days=1))])
        mine = span(day, start, stop)
        for other in others:
            theirs = span(other.date_from, other.hour_from, other.hour_to)
            if theirs[0] < mine[1] and mine[0] < theirs[1]:
                raise UserError(self.env._("These hours overlap another overtime request of yours."))
        if self.env["hr.leave"].sudo().search_count([
                ("employee_id", "=", employee.id), ("state", "=", "validate"),
                ("request_date_from", "<=", day), ("request_date_to", ">=", day)]):
            raise UserError(self.env._("You are on leave that day."))
        return {"date_from": day, "date_to": day, "hour_from": start, "hour_to": stop, "hours": round(length, 2)}

    def _algharb_rest_day(self, day):
        """The company's weekly rest day, or a public holiday."""
        if str(day.weekday()) == self.company_id.sudo().algharb_weekly_rest:
            return True
        start = datetime.datetime.combine(day, datetime.time(12, 0))
        return bool(self.env["resource.calendar.leaves"].sudo().search_count([
            ("resource_id", "=", False), ("company_id", "in", [False, self.company_id.id]),
            ("date_from", "<=", start), ("date_to", ">=", start)]))

    def _algharb_overtime_split(self):
        self.ensure_one()
        return overtime_split(self.date_from, self.hour_from, self.hour_to, self._algharb_rest_day)

    def _algharb_pay_overtime(self):
        """Approved hours go to payroll: the payslip of that month pays them, else the next one."""
        self.ensure_one()
        split = self._algharb_overtime_split()
        entry = self.env["algharb.overtime.entry"].sudo().create({
            "name": self.name, "employee_id": self.employee_id.id, "company_id": self.company_id.id,
            "date": self.date_from, "hours_25": split["25"], "hours_50": split["50"], "hours_100": split["100"]})
        self.sudo().overtime_id = entry

    def _algharb_clocked(self):
        """What the clock-in records say about that day, for whoever decides; None without records."""
        self.ensure_one()
        if "algharb.attendance" not in self.env or not self.date_from:
            return None
        attendance = self.env["algharb.attendance"].sudo().with_company(self.company_id)
        rows = attendance._algharb_sheets(self.employee_id.sudo(), self.date_from, self.date_from)
        for _day, sheet, found in rows.get(self.employee_id.id, []):
            if found:
                row = attendance._algharb_day_row(_day, sheet)
                # Without working hours to compare with, nothing is "beyond the schedule".
                scheduled = self.employee_id.sudo().algharb_schedule_id or attendance._algharb_default_schedule()
                return {"first_in": row["first_in"], "last_out": row["last_out"], "worked": row["worked"],
                        "extra": row["extra"] if scheduled else None}
        return None

    # ---------------------------------------------------------------- expenses

    @api.model
    def _algharb_expense_lines(self, lines, existing=None):
        """The commands writing the expenses filled in. Each needs its receipt; a line kept from a request sent
        back keeps the one it has when no new file is chosen."""
        lines = lines if isinstance(lines, list) else []
        if not 1 <= len(lines) <= MAX_LINES:
            raise UserError(self.env._("Enter between 1 and %s expenses.", MAX_LINES))
        kept = {line.id: line for line in existing.expense_ids} if existing else {}
        today = fields.Date.context_today(self)
        commands, used = [], set()
        for line in lines:
            try:
                amount = round(float(line.get("amount") or 0), 2)
                date = fields.Date.to_date(line.get("date") or None)
                line_id = int(line.get("id") or 0)
            except (AttributeError, TypeError, ValueError, OverflowError) as e:
                raise UserError(self.env._("Each expense needs a date, a category and an amount.")) from e
            category = line.get("category")
            if not date or not 0 < amount < 1_000_000 or category not in dict(EXPENSE_CATEGORIES):
                raise UserError(self.env._("Each expense needs a date, a category and an amount."))
            if not today - datetime.timedelta(days=365) <= date <= today:
                raise UserError(self.env._("An expense is dated within the past year."))
            values = {"date": date, "category": category, "amount": amount,
                      "note": (line.get("note") or "").strip()[:200] or False}
            values.update(self._algharb_read_file(line.get("file"), line.get("file_name")))
            old = line_id in kept and line_id not in used
            if not old and not values.get("attachment"):
                raise UserError(self.env._("Attach the receipt of each expense."))
            if old:
                used.add(line_id)
                commands.append((1, line_id, values))
            else:
                commands.append((0, 0, values))
        return commands + [(2, line_id, 0) for line_id in kept.keys() - used]

    def _algharb_reimburse(self):
        """An approved claim goes to payroll: the next payslip pays it back."""
        self.ensure_one()
        claim = self.env["algharb.expense.claim"].sudo().create({
            "name": self.name, "employee_id": self.employee_id.id, "company_id": self.company_id.id,
            "date": fields.Date.context_today(self), "amount": self.amount})
        self.sudo().claim_id = claim

    # ---------------------------------------------------------------- advances and loans

    @api.model
    def _algharb_limits(self, employee):
        """What this employee may ask for, or None without a wage on file."""
        version = employee.sudo().version_id
        if version.wage <= 0:
            return None
        company = employee.sudo().company_id
        running = self.env["algharb.salary.advance"].sudo().search(
            [("employee_id", "=", employee.id), ("company_id", "=", company.id), ("state", "=", "running")])
        monthly = lambda rows: sum(float(installment_due(a.installment, a.remaining)) for a in rows)
        dependents = version.children + (1 if version.marital == "married" else 0)
        net = float(compute_payslip(version.wage, min(dependents, 6), year=fields.Date.context_today(self).year).net)
        return {
            "advance_max": round(version.wage * company.algharb_advance_max_salaries, 2),
            "loan_monthly_max": max(
                round(float(loan_ceiling(version.wage)) - monthly(running.filtered(lambda a: a.kind == "loan")), 2), 0),
            "repayable": max(round(net - monthly(running), 2), 0),
            "running": sorted(set(running.mapped("kind"))),
        }

    @api.model
    def _algharb_check_money(self, employee, code, amount, months, existing=None):
        money = self.env["res.currency"].browse(employee.sudo().company_id.currency_id.id).with_env(self.env).format
        if not 0 < amount < 10_000_000:
            raise UserError(self.env._("Enter the amount and the number of months."))
        if not 1 <= months <= MAX_MONTHS[code]:
            raise UserError(self.env._("Choose between 1 and %s months.", MAX_MONTHS[code]))
        limits = self._algharb_limits(employee)
        if limits is None:
            raise UserError(self.env._("Your wage is not recorded yet: ask human resources."))
        waiting = self.sudo().search_count([
            ("employee_id", "=", employee.id), ("state", "in", ("pending", "returned")),
            ("type_id.code", "=", code), ("id", "!=", existing.id if existing else 0)])
        if waiting or code in limits["running"]:
            raise UserError(self.env._("You already have one waiting or not yet repaid."))
        installment = float(monthly_installment(amount, months))
        if code == "advance" and amount > limits["advance_max"]:
            raise UserError(self.env._("An advance is at most %s.", money(limits["advance_max"])))
        if code == "loan" and installment > limits["loan_monthly_max"]:
            raise UserError(self.env._(
                "A loan takes at most a tenth of the wage (Labour Code art. 386): %(max)s a month is still "
                "possible, and this asks for %(monthly)s. Spread it over more months or ask for less.",
                max=money(limits["loan_monthly_max"]), monthly=money(installment)))
        if installment > limits["repayable"]:
            raise UserError(self.env._(
                "The monthly repayment would exceed your net salary: spread it over more months."))

    def _algharb_grant(self):
        """An approved advance or loan goes to payroll: the payslips take the instalments from then on."""
        self.ensure_one()
        code = self.type_id.code
        self._algharb_check_money(self.employee_id, code, self.amount, self.months, existing=self)
        today = fields.Date.context_today(self)
        start = today.replace(day=1)
        if code == "loan":  # an advance comes out of this month's pay, a loan starts next month
            start = fields.Date.add(start, months=1)
        advance = self.env["algharb.salary.advance"].sudo().with_context(mail_create_nosubscribe=True).create({
            "employee_id": self.employee_id.id, "company_id": self.company_id.id, "kind": code, "date": today,
            "start_month": start, "amount": self.amount,
            "installment": float(monthly_installment(self.amount, self.months)), "note": self.name})
        self.sudo().advance_id = advance

    def _algharb_on_approved(self):
        super()._algharb_on_approved()
        code = self.type_id.code
        if code in MONEY_CODES:
            self._algharb_grant()
        if code == "expense":
            self._algharb_reimburse()
        if code == "overtime":
            self._algharb_pay_overtime()
        if code not in LEAVE_CODES:
            return
        leave = self.env["hr.leave"].sudo().with_context(mail_create_nosubscribe=True).create({
            "employee_id": self.employee_id.id, "holiday_status_id": self._algharb_leave_type(code).id,
            "request_date_from": self.date_from, "request_date_to": self.date_to, "name": self.name})
        if leave.state != "validate":
            leave.action_approve(check_state=False)
        self.sudo().leave_id = leave

    # ---------------------------------------------------------------- certificates

    def _algharb_certificate(self):
        """The sentences of a certificate, in the language of the environment."""
        self.ensure_one()
        env = self.env
        employee = self.employee_id.sudo()
        company = self.company_id.sudo()
        partner = company.partner_id
        fmt = lambda day: day.strftime("%d/%m/%Y")
        hired = employee._algharb_seniority_start()
        left = employee.departure_date if not employee.active else False
        identity = [env._("national ID card no. %s", employee.identification_id)] if employee.identification_id else []
        if employee.ssnid:
            identity.append(env._("CNSS no. %s", employee.ssnid))
        identifiers = [f"{label}: {partner[name]}" for name, label in
                       (("ma_ice", "ICE"), ("ma_rc", "RC"), ("ma_if", "IF"), ("ma_cnss", "CNSS"))
                       if name in partner._fields and partner[name]]
        lines = [env._("We, %(company)s, certify that %(name)s%(identity)s", company=company.name,
                       name=employee.name, identity=f" ({', '.join(identity)})" if identity else "")]
        job = employee.job_title or employee.job_id.name or env._("employee")
        if left:
            lines.append(env._("worked for our company from %(start)s to %(end)s as %(job)s.",
                               start=fmt(hired) if hired else "—", end=fmt(left), job=job))
        elif hired:
            lines.append(env._("has worked for our company since %(start)s as %(job)s.", start=fmt(hired), job=job))
        else:
            lines.append(env._("works for our company as %s.", job))
        salary = ""
        if self.type_id.code == "cert_salary":
            slip = env["algharb.payslip"].sudo().search(
                [("employee_id", "=", employee.id), ("state", "=", "done")], order="date_to desc", limit=1)
            if not slip:
                raise UserError(env._("A salary certificate needs a validated payslip."))
            salary = env._("Monthly salary (%(month)s): gross %(gross)s, net paid %(net)s.",
                           month=slip.date_to.strftime("%m/%Y"),
                           gross=slip.currency_id.with_env(env).format(slip.gross),
                           net=slip.currency_id.with_env(env).format(slip.net_paid - slip.expense_total))
        return {
            "title": env._("Salary certificate") if salary else env._("Work certificate"),
            "lines": lines, "salary": salary,
            "purpose": env._("This certificate is issued at the request of the person concerned, to serve as needed."),
            "place": env._("Issued at %(city)s on %(date)s.", city=company.city or "—",
                           date=fmt(fields.Date.context_today(self))),
            "signature": env._("The employer"), "stamp": env._("Signature and stamp"),
            "company": company.name, "address": " ".join(filter(None, [company.street, company.zip, company.city])),
            "identifiers": " · ".join(identifiers), "reference": self.name,
        }


class AlgharbRequestExpense(models.Model):
    """One expense of a claim, with its receipt."""
    _name = "algharb.request.expense"
    _description = "Claimed Expense"
    _order = "date, id"

    request_id = fields.Many2one("algharb.request", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="request_id.company_id", store=True, index=True)
    date = fields.Date(string="Date", required=True)
    category = fields.Selection(EXPENSE_CATEGORIES, string="Category", required=True)
    amount = fields.Float(string="Amount", required=True)
    note = fields.Char(string="Note")
    attachment = fields.Binary(string="Receipt", attachment=True)
    attachment_name = fields.Char(string="File Name")
