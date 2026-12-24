from odoo import _, api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_payroll import installment_due


def _money(env, value, label):
    try:
        amount = float(value)
    except (TypeError, ValueError):
        raise UserError(env._("%s must be a number.", label)) from None
    if amount < 0:
        raise UserError(env._("%s cannot be negative.", label))
    return amount


class AlgharbPayrollElement(models.Model):
    """Web frontend API for the salary elements catalogue (HR managers)."""
    _inherit = "algharb.payroll.element"

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "code": self.code or "", "kind": self.kind, "per_day": self.per_day,
            "ir_cap": self.ir_cap if self.ir_capped else None,
            "cnss_cap": self.cnss_cap if self.cnss_capped else None,
            "active": self.active,
        }

    @api.model
    def _algharb_choices(self, company=None):
        company = company or self.env.company
        self._algharb_ensure_defaults(company)
        return [e._algharb_row() for e in self.search([("company_id", "=", company.id)])]

    @api.model
    def algharb_elements(self):
        return self._algharb_choices()

    @api.model
    def algharb_element_save(self, vals):
        """Creates (no id) or updates an element. A cap of None means no cap."""
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(_("Give the element a name."))
        kind = vals.get("kind")
        if kind not in ("taxable", "exempt"):
            raise UserError(_("Choose a taxable bonus or an exempt allowance."))
        data = {"name": name, "code": (vals.get("code") or "").strip() or False, "kind": kind,
                "per_day": bool(vals.get("per_day")) and kind == "exempt"}
        for key in ("ir_cap", "cnss_cap"):
            cap = vals.get(key)
            capped = kind == "exempt" and cap not in (None, "")
            data[key.replace("_cap", "_capped")] = capped
            data[key] = _money(self.env, cap, _("A cap")) if capped else 0
        if vals.get("id"):
            element = self.browse(int(vals["id"])).exists()
            if not element or element.company_id != self.env.company:
                raise UserError(_("This element no longer exists."))
            element.write(data)
        else:
            element = self.create({**data, "company_id": self.env.company.id, "sequence": 100})
        return element._algharb_row()

    @api.model
    def algharb_element_archive(self, element_id, active=False):
        element = self.with_context(active_test=False).browse(int(element_id)).exists()
        if not element or element.company_id != self.env.company:
            raise UserError(_("This element no longer exists."))
        element.active = bool(active)
        return True


class AlgharbPayslip(models.Model):
    _inherit = "algharb.payslip"

    def _algharb_element(self, element_id):
        element = self.env["algharb.payroll.element"].browse(int(element_id or 0)).exists()
        if not element or element.company_id != self.company_id:
            raise UserError(_("Choose a salary element."))
        return element

    def algharb_line_add(self, element_id, amount, days=0, recurring=False):
        """Adds a named bonus or allowance; recurring also adds it to the employee's monthly elements."""
        self.ensure_one()
        self._algharb_check_draft()
        element = self._algharb_element(element_id)
        amount = _money(self.env, amount, _("The amount"))
        if not amount:
            raise UserError(_("The amount must be positive."))
        days = _money(self.env, days or 0, _("Days")) if element.per_day else 0
        self.env["algharb.payslip.line"].create({
            "payslip_id": self.id, "element_id": element.id, "amount": amount, "days": days,
        })
        if recurring:
            self._algharb_set_recurring(self.employee_id, element, amount)
        return self.algharb_detail()

    def algharb_line_remove(self, line_id):
        self.ensure_one()
        line = self.line_ids.filtered(lambda l: l.id == int(line_id))
        if not line:
            raise UserError(_("This element is no longer on the payslip."))
        line.unlink()
        return self.algharb_detail()

    def algharb_repayment_set(self, repayment_id, amount):
        """Changes this month's instalment of an advance, e.g. 0 to skip a month."""
        self.ensure_one()
        rep = self.repayment_ids.filtered(lambda r: r.id == int(repayment_id))
        if not rep:
            raise UserError(_("This repayment is no longer on the payslip."))
        rep.amount = _money(self.env, amount, _("The repayment"))
        return self.algharb_detail()

    # ------------------------------------------------------------ employee file
    @api.model
    def _algharb_set_recurring(self, employee, element, amount):
        Recurring = self.env["algharb.employee.element"]
        existing = Recurring.search([("employee_id", "=", employee.id), ("element_id", "=", element.id)], limit=1)
        if existing:
            existing.amount = amount
        else:
            Recurring.create({"employee_id": employee.id, "element_id": element.id, "amount": amount})

    @api.model
    def _algharb_employee(self, employee_id):
        employee = self.env["hr.employee"].browse(int(employee_id or 0)).exists()
        if not employee or employee.company_id != self.env.company:
            raise UserError(_("This employee no longer exists."))
        return employee

    @api.model
    def algharb_payroll_employees(self):
        self._algharb_check_hr()
        employees = self.env["hr.employee"].search([("company_id", "=", self.env.company.id)], order="name")
        running = self.env["algharb.salary.advance"].search([
            ("employee_id", "in", employees.ids), ("state", "=", "running"),
        ])
        rows = []
        for employee in employees:
            emp = employee.sudo()
            rows.append({
                "id": employee.id, "name": employee.name, "job": employee.job_title or "",
                "phone": emp.mobile_phone or emp.work_phone or "", "license_state": emp._algharb_license_state(),
                "wage": emp.version_id.wage, "cimr_rate": emp.ma_cimr_rate,
                "recurring": sum(emp.algharb_element_ids.mapped("amount")),
                "advances": sum(running.filtered(lambda a: a.employee_id == employee).mapped("remaining")),
            })
        return rows

    @api.model
    def algharb_employee_profile(self, employee_id):
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        emp = employee.sudo()
        Advance = self.env["algharb.salary.advance"]
        return {
            "id": employee.id, "name": employee.name, "job": employee.job_title or "",
            "wage": emp.version_id.wage, "seniority_date": fields.Date.to_string(emp._algharb_seniority_start()),
            "cimr_rate": emp.ma_cimr_rate, "cimr_employer_rate": emp.ma_cimr_employer_rate,
            "mutual_employee": emp.ma_mutual_employee, "mutual_employer": emp.ma_mutual_employer,
            "recurring": [{
                "id": rec.id, "element_id": rec.element_id.id, "element": rec.element_id.name,
                "kind": rec.element_id.kind, "amount": rec.amount,
            } for rec in emp.algharb_element_ids],
            "advances": [a._algharb_row() for a in Advance.search([("employee_id", "=", employee.id)])],
            "elements": self.env["algharb.payroll.element"]._algharb_choices(),
        }

    @api.model
    def algharb_employee_profile_save(self, employee_id, vals):
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        data = {}
        for key, field in (("cimr_rate", "ma_cimr_rate"), ("cimr_employer_rate", "ma_cimr_employer_rate")):
            if vals.get(key) is not None:
                rate = _money(self.env, vals[key], _("A rate"))
                if rate > 0.3:
                    raise UserError(_("CIMR rates are a share of the gross, at most 30%."))
                data[field] = rate
        for key, field in (("mutual_employee", "ma_mutual_employee"), ("mutual_employer", "ma_mutual_employer")):
            if vals.get(key) is not None:
                data[field] = _money(self.env, vals[key], _("The amount"))
        employee.sudo().write(data)
        return self.algharb_employee_profile(employee.id)

    @api.model
    def algharb_employee_element_add(self, employee_id, element_id, amount):
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        element = self.env["algharb.payroll.element"].browse(int(element_id or 0)).exists()
        if not element or element.company_id != employee.company_id:
            raise UserError(_("Choose a salary element."))
        amount = _money(self.env, amount, _("The amount"))
        if not amount:
            raise UserError(_("The amount must be positive."))
        self._algharb_set_recurring(employee, element, amount)
        return self.algharb_employee_profile(employee.id)

    @api.model
    def algharb_employee_element_remove(self, employee_id, recurring_id):
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        rec = self.env["algharb.employee.element"].browse(int(recurring_id)).exists()
        if rec.employee_id == employee:
            rec.unlink()
        return self.algharb_employee_profile(employee.id)


class AlgharbSalaryAdvance(models.Model):
    _inherit = "algharb.salary.advance"

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "employee_id": self.employee_id.id, "employee": self.employee_id.name, "kind": self.kind,
            "date": fields.Date.to_string(self.date), "start_month": fields.Date.to_string(self.start_month),
            "amount": self.amount, "installment": self.installment, "repaid": self.repaid,
            "remaining": self.remaining, "state": self.state, "note": self.note or "",
            "paid_entry": (self["move_id"].name or False) if "move_id" in self._fields else False,
        }

    @api.model
    def algharb_advances(self, status="running"):
        domain = [("company_id", "=", self.env.company.id)]
        if status in ("running", "done"):
            domain.append(("state", "=", status))
        advances = self.search(domain)
        running = self.search([("company_id", "=", self.env.company.id), ("state", "=", "running")])
        return {
            "rows": [a._algharb_row() for a in advances],
            "totals": {"remaining": sum(running.mapped("remaining")), "count": len(running),
                       "monthly": sum(installment_due(a.installment, a.remaining) for a in running)},
            "can_pay": "move_id" in self._fields,
        }

    @api.model
    def algharb_payment_journals(self):
        if "move_id" not in self._fields:
            return []
        journals = self.env["account.journal"].search([
            ("type", "in", ("bank", "cash")), ("company_id", "=", self.env.company.id),
        ])
        return [{"id": j.id, "name": j.name, "type": j.type} for j in journals]

    @api.model
    def algharb_advance_create(self, vals):
        employee = self.env["algharb.payslip"]._algharb_employee(vals.get("employee_id"))
        kind = vals.get("kind") if vals.get("kind") in ("advance", "loan") else "advance"
        amount = _money(self.env, vals.get("amount"), _("The amount"))
        installment = _money(self.env, vals.get("installment") or amount, _("The instalment"))
        if not amount:
            raise UserError(_("The amount must be positive."))
        date = fields.Date.to_date(vals.get("date")) or fields.Date.context_today(self)
        start = fields.Date.to_date(vals.get("start_month")) or date
        advance = self.create({
            "employee_id": employee.id, "company_id": self.env.company.id, "kind": kind, "date": date,
            "start_month": start, "amount": amount, "installment": installment,
            "note": (vals.get("note") or "").strip() or False,
        })
        if vals.get("journal_id") and "move_id" in self._fields:
            advance.action_pay(vals["journal_id"])
        return advance.id

    def _algharb_schedule(self):
        """The months left to repay, from the first month without a payslip instalment."""
        self.ensure_one()
        done = self.repayment_ids.filtered(lambda r: r.payslip_id.state == "done")
        rows = [{
            "month": fields.Date.to_string(rep.payslip_id.date_from), "amount": rep.amount,
            "state": rep.payslip_id.state, "payslip_id": rep.payslip_id.id,
        } for rep in self.repayment_ids.sorted(lambda r: r.payslip_id.date_from)]
        left = self.remaining - sum((self.repayment_ids - done).mapped("amount"))
        months = [r["month"] for r in rows]
        month = fields.Date.to_date(max(months)) if months else None
        if month:
            month = fields.Date.add(month, months=1)
        else:
            month = self.start_month
        while self.currency_id.compare_amounts(left, 0) > 0 and len(rows) < 120:
            due = float(installment_due(self.installment, left))
            rows.append({"month": fields.Date.to_string(month), "amount": due, "state": "planned", "payslip_id": False})
            left -= due
            month = fields.Date.add(month, months=1)
        return rows

    def algharb_advance_detail(self):
        self.ensure_one()
        return {**self._algharb_row(), "schedule": self._algharb_schedule()}

    def algharb_advance_update(self, vals):
        """Changes the instalment or the first month while nothing is repaid yet, or the instalment afterwards."""
        self.ensure_one()
        data = {}
        if vals.get("installment") is not None:
            data["installment"] = _money(self.env, vals["installment"], _("The instalment"))
        if vals.get("start_month"):
            data["start_month"] = fields.Date.to_date(vals["start_month"])
        if vals.get("note") is not None:
            data["note"] = (vals["note"] or "").strip() or False
        self.write(data)
        return self.algharb_advance_detail()

    def algharb_advance_delete(self):
        self.ensure_one()
        self.unlink()
        return True
