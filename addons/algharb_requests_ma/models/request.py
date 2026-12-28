import datetime

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_leave import BIRTH_DAYS, CERTIFICATE_AFTER, MATERNITY_DAYS, SPECIAL

# The request types every company starts with: code -> (name, steps, can be refused). Steps are approver kinds; a
# pair (kind, days) applies only above that many days.
DEFAULT_TYPES = [
    ("leave_annual", "Annual leave", ["manager", "hr"], True),
    ("leave_special", "Family event leave", ["manager", "hr"], False),
    ("leave_birth", "Birth leave", ["hr"], False),
    ("leave_maternity", "Maternity leave", ["hr"], False),
    ("leave_sick", "Sickness leave", ["hr"], False),
    ("leave_unpaid", "Unpaid leave", ["manager", "hr", "director"], True),
    ("cert_work", "Work certificate", ["hr"], False),
    ("cert_salary", "Salary certificate", ["hr"], False),
]
LEAVE_CODES = [code for code, *_rest in DEFAULT_TYPES if code.startswith("leave_")]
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
                "step_ids": [(0, 0, {"sequence": i, "kind": kind}) for i, kind in enumerate(steps, 1)]})
            for lang in langs:
                if lang != "en_US":
                    record.with_context(lang=lang).name = self.with_context(lang=lang)._algharb_type_label(code)

    def _algharb_type_label(self, code):
        return {
            "leave_annual": self.env._("Annual leave"), "leave_special": self.env._("Family event leave"),
            "leave_birth": self.env._("Birth leave"), "leave_maternity": self.env._("Maternity leave"),
            "leave_sick": self.env._("Sickness leave"), "leave_unpaid": self.env._("Unpaid leave"),
            "cert_work": self.env._("Work certificate"), "cert_salary": self.env._("Salary certificate"),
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
               "days": 0.0, "event": False, "certificate_lang": False}
        out.update(self._algharb_read_file(vals.get("file"), vals.get("file_name")))
        if code.startswith("cert_"):
            out["certificate_lang"] = vals.get("lang") if vals.get("lang") in ("ar", "fr", "en") else "fr"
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
            ("date_from", "<=", date_to), ("date_to", ">=", date_from),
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

    def _algharb_on_approved(self):
        super()._algharb_on_approved()
        code = self.type_id.code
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
                           net=slip.currency_id.with_env(env).format(slip.net_paid))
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
