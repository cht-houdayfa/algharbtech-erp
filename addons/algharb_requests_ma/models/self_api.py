import datetime

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from odoo.addons.algharb_payroll_ma.lib.ma_payroll import monthly_installment

from .request import LEAVE_CODES


class AlgharbSelf(models.AbstractModel):
    """Web frontend API of the employee's page and of whoever decides on requests. Everything is read with sudo after
    checking whose it is: an employee sees their own, an approver the requests waiting for them."""
    _name = "algharb.self"
    _inherit = "algharb.self.tools"
    _description = "Employee Self-service API"

    def _algharb_optional_me(self):
        return self.env["hr.employee"]._algharb_of_user(self.env.user, self.env.company)

    def _algharb_inbox(self):
        requests = self.env["algharb.request"].sudo().search(
            [("company_id", "=", self.env.company.id), ("state", "=", "pending")], order="id")
        return requests.filtered(lambda r: r._algharb_can_decide(self.env.user))

    def _algharb_row(self, request):
        # A portal account decides too and may not read the types: sudo, in the reader's language.
        kind = request.type_id.sudo().with_context(lang=self.env.lang)
        step = request._algharb_current_step()
        waiting = request._algharb_deciders(step)[0].mapped("name") if request.state == "pending" and step else []
        return {
            "id": request.id, "name": request.name, "code": kind.code, "type": kind.name,
            "employee_id": request.employee_id.id, "employee": request.employee_id.name, "state": request.state,
            "date_from": fields.Date.to_string(request.date_from) or None,
            "date_to": fields.Date.to_string(request.date_to) or None,
            "days": request.days, "event": request.event or "", "note": request.note or "",
            "lang": request.certificate_lang or "", "file_name": request.attachment_name or "",
            "created": fields.Date.to_string(request.create_date.date()), "waiting_for": waiting,
            "can_refuse": kind.can_refuse, "hour_from": request.hour_from, "hour_to": request.hour_to,
            "hours": request.hours, "amount": request.amount, "months": request.months,
            "installment": float(monthly_installment(request.amount, request.months)) if request.months else 0.0,
        }

    @api.model
    def algharb_info(self):
        self._algharb_require()
        company = self.env.company
        Type = self.env["algharb.wf.type"]
        Type._algharb_ensure_types(company)
        employee = self._algharb_optional_me()
        out = {"employee": None, "balance": None, "requests": [], "payslips": [], "types": [],
               "to_approve": len(self._algharb_inbox()), "is_hr": self.env.user.has_group("hr.group_hr_user"),
               "advances": [], "limits": None}
        if not employee:
            return out
        types = Type.sudo().search([("company_id", "=", company.id)])
        out["employee"] = {"id": employee.id, "name": employee.name, "job": employee.job_title or "",
                           "company": company.name}
        out["balance"] = employee._algharb_leave_balance()
        out["limits"] = self.env["algharb.request"]._algharb_limits(employee)
        advances = self.env["algharb.salary.advance"].sudo().search(
            [("employee_id", "=", employee.id), ("company_id", "=", company.id)], limit=12)
        out["advances"] = [{
            "id": a.id, "kind": a.kind, "date": fields.Date.to_string(a.date), "amount": a.amount,
            "installment": a.installment, "repaid": a.repaid, "remaining": a.remaining, "state": a.state,
        } for a in advances]
        out["types"] = [{"code": t.code, "name": t.with_context(lang=self.env.lang).name} for t in types]
        requests = self.env["algharb.request"].sudo().search([("employee_id", "=", employee.id)], limit=40)
        out["requests"] = [self._algharb_row(r) for r in requests]
        slips = self.env["algharb.payslip"].sudo().search(
            [("employee_id", "=", employee.id), ("state", "=", "done")], order="date_to desc", limit=36)
        out["payslips"] = [{"id": s.id, "month": s.date_to.strftime("%Y-%m"), "net": s.net_paid} for s in slips]
        return out

    @api.model
    def algharb_send(self, vals):
        """A new request, or the corrected version of one that was sent back."""
        employee = self._algharb_me()
        vals = vals or {}
        Request = self.env["algharb.request"].sudo()
        existing = Request.browse()
        if vals.get("id"):
            existing = Request.search([("id", "=", int(vals["id"])), ("employee_id", "=", employee.id),
                                       ("state", "=", "returned")])
            if not existing:
                raise UserError(self.env._("This request cannot be changed any more."))
            request_type = existing.type_id
        else:
            self.env["algharb.wf.type"]._algharb_ensure_types(self.env.company)
            request_type = self.env["algharb.wf.type"].sudo().search(
                [("company_id", "=", self.env.company.id), ("code", "=", vals.get("code"))])
            if not request_type:
                raise UserError(self.env._("Choose what you are asking for."))
            if Request.search_count([("employee_id", "=", employee.id), ("state", "in", ("pending", "returned"))]) >= 20:
                raise UserError(self.env._("You already have many requests waiting."))
        data = Request._algharb_values(employee, request_type, vals, existing)
        if request_type.code == "cert_salary" and not self.env["algharb.payslip"].sudo().search_count(
                [("employee_id", "=", employee.id), ("state", "=", "done")]):
            raise UserError(self.env._("A salary certificate needs a validated payslip: ask human resources."))
        if existing:
            existing.write(data)
            request = existing
        else:
            request = Request.create({**data, "type_id": request_type.id, "employee_id": employee.id,
                                      "company_id": self.env.company.id})
        request._algharb_log("send", data.get("note") or "")
        request._algharb_send()
        return request.id

    def _algharb_visible(self, request_id):
        """The request, for its employee, whoever may decide on it or has decided, and human resources."""
        request = self.env["algharb.request"].sudo().search(
            [("id", "=", int(request_id)), ("company_id", "=", self.env.company.id)])
        if request:
            me = self._algharb_optional_me()
            if (request.employee_id == me or self.env.user.has_group("hr.group_hr_user")
                    or request._algharb_can_decide(self.env.user)
                    or self.env.user in request.step_ids.decided_by):
                return request
        raise AccessError(self.env._("This request is not yours to see."))

    @api.model
    def algharb_detail(self, request_id):
        self._algharb_require()
        request = self._algharb_visible(request_id)
        me = self._algharb_optional_me()
        steps = []
        for step in request.step_ids.filtered(lambda s: s.state != "skipped").sorted("sequence"):
            names = (step.decided_by.name if step.decided_by
                     else ", ".join(request._algharb_deciders(step)[0].mapped("name")))
            steps.append({"kind": step.kind, "state": step.state, "who": names or "", "escalated": step.escalated,
                          "at": step.decided_at.strftime("%Y-%m-%d") if step.decided_at else None})
        slip = request.claim_id.payslip_id
        kind_code = request.type_id.sudo().code
        extra = None
        if kind_code == "overtime":
            paid = request.overtime_id.payslip_id
            extra = {
                "split": request._algharb_overtime_split(), "clocked": request._algharb_clocked(),
                "month": paid.date_to.strftime("%Y-%m") if paid else None,
                "paid": paid.state == "done" if paid else False,
                "removed": request.state == "approved" and not request.overtime_id,
            }
        return {
            **self._algharb_row(request), "steps": steps, "overtime": extra,
            "lines": [{"id": e.id, "date": fields.Date.to_string(e.date), "category": e.category,
                       "amount": e.amount, "note": e.note or "", "file_name": e.attachment_name or ""}
                      for e in request.expense_ids],
            "reimbursement": {"month": slip.date_to.strftime("%Y-%m") if slip else None,
                              "paid": slip.state == "done" if slip else False} if request.claim_id else None,
            "history": [{"action": line.action, "who": line.user_id.name, "note": line.note or "",
                         "at": line.create_date.strftime("%Y-%m-%d")} for line in request.log_ids],
            "mine": request.employee_id == me,
            "can_decide": request._algharb_can_decide(self.env.user),
        }

    @api.model
    def algharb_cancel(self, request_id):
        employee = self._algharb_me()
        request = self._algharb_visible(request_id)
        if request.employee_id != employee:
            raise AccessError(self.env._("Only the person who asked can cancel a request."))
        request._algharb_cancel()
        return True

    @api.model
    def algharb_inbox(self):
        """The requests waiting for the signed-in user, with what helps decide: balance and who is already away."""
        self._algharb_require()
        rows = []
        for request in self._algharb_inbox():
            row = self._algharb_row(request)
            row["balance"] = (request.employee_id._algharb_leave_balance()["balance"]
                              if request.type_id.code == "leave_annual" else None)
            away = []
            department = request.employee_id.department_id
            if request.date_from and department and request.type_id.sudo().code in LEAVE_CODES:
                away = self.env["hr.leave"].sudo().search([
                    ("state", "=", "validate"), ("employee_id", "!=", request.employee_id.id),
                    ("employee_id.department_id", "=", department.id),
                    ("request_date_from", "<=", request.date_to), ("request_date_to", ">=", request.date_from),
                ]).employee_id.mapped("name")
            row["away"] = away
            overtime = request.type_id.sudo().code == "overtime"
            row["clocked"] = request._algharb_clocked() if overtime else None
            rows.append(row)
        return rows

    @api.model
    def algharb_decide(self, request_id, action, note=""):
        self._algharb_require()
        request = self._algharb_visible(request_id)
        request._algharb_decide(action, note)
        return request.state

    # ---------------------------------------------------------------- my substitute

    def _algharb_people(self):
        company = self.env.company
        users = self.env["res.users"].sudo().search(
            [("company_ids", "in", company.id), ("share", "=", False), ("id", "!=", self.env.uid)])
        accounts = self.env["hr.employee"].sudo().search(
            [("company_id", "=", company.id), ("algharb_account_id", "!=", False)]).algharb_account_id
        return (users | accounts).filtered(lambda u: u.active and u.id != self.env.uid).sorted("name")

    @api.model
    def algharb_substitute(self):
        self._algharb_require()
        Delegation = self.env["algharb.wf.delegation"].sudo()
        mine = Delegation.search([("user_id", "=", self.env.uid), ("company_id", "=", self.env.company.id),
                                  ("date_to", ">=", fields.Date.context_today(self))])
        return {
            "standing": self.env.user.sudo().algharb_substitute_id.id or False,
            "periods": [{"id": d.id, "delegate": d.delegate_id.name, "date_from": fields.Date.to_string(d.date_from),
                         "date_to": fields.Date.to_string(d.date_to)} for d in mine],
            "people": [{"id": u.id, "name": u.name} for u in self._algharb_people()],
        }

    def _algharb_person(self, user_id):
        person = self._algharb_people().filtered(lambda u: u.id == int(user_id or 0))
        if not person:
            raise UserError(self.env._("Choose the substitute."))
        return person

    @api.model
    def algharb_substitute_standing(self, user_id=False):
        self._algharb_require()
        self.env.user.sudo().algharb_substitute_id = self._algharb_person(user_id) if user_id else False
        return True

    @api.model
    def algharb_substitute_add(self, user_id, date_from, date_to):
        self._algharb_require()
        start, end = fields.Date.to_date(date_from or None), fields.Date.to_date(date_to or None)
        if not start or not end:
            raise UserError(self.env._("Choose the dates."))
        self.env["algharb.wf.delegation"].sudo().create({
            "user_id": self.env.uid, "delegate_id": self._algharb_person(user_id).id, "date_from": start,
            "date_to": end, "company_id": self.env.company.id})
        return True

    @api.model
    def algharb_substitute_remove(self, delegation_id):
        self._algharb_require()
        self.env["algharb.wf.delegation"].sudo().search(
            [("id", "=", int(delegation_id)), ("user_id", "=", self.env.uid)]).unlink()
        return True
