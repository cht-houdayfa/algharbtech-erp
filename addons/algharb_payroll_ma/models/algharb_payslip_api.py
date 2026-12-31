from odoo import _, api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_payroll import declared_days

# what the frontend may change on a draft payslip
INPUT_FIELDS = (
    "base_salary", "overtime_hours_25", "overtime_hours_50", "overtime_hours_100", "bonuses", "allowances_exempt",
    "paid_leave_days", "unpaid_hours", "sick_hours", "dependents", "cnss_days", "cimr_rate", "cimr_employer_rate",
    "mutual_employee", "mutual_employer",
)
AMOUNT_FIELDS = (
    "absence_amount", "overtime_amount", "seniority_amount", "gross", "cnss_employee", "amo_employee", "frais_pro",
    "net_taxable", "ir", "net", "net_paid", "employer_cnss", "employer_amo", "employer_family", "employer_tfp",
    "employer_total", "total_cost", "elements_taxable", "elements_exempt", "exempt_total", "cnss_base", "pay_total",
    "cimr_employee", "cimr_employer", "repayment_total", "expense_total",
)


class AlgharbPayslip(models.Model):
    """Small API for the web frontend's payroll screens (HR managers, like the payslips themselves)."""
    _inherit = "algharb.payslip"

    def _algharb_booked(self):
        self.ensure_one()
        move = self["move_id"] if "move_id" in self._fields else False
        return move.name if move else False

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id,
            "employee": self.employee_id.name,
            "job": self.employee_id.job_title or "",
            "state": self.state,
            "base_salary": self.base_salary,
            "gross": self.gross,
            "deductions": self.cnss_employee + self.amo_employee + self.ir,
            "ir": self.ir,
            "net_paid": self.net_paid,
            "total_cost": self.total_cost,
            "booked": self._algharb_booked(),
        }

    @api.model
    def algharb_month(self, year, month):
        """The payslips of a month, their totals, and what is left to do."""
        date_from, date_to = self._default_period(int(year), int(month))
        company = self.env.company
        slips = self.search([("company_id", "=", company.id), ("date_from", "=", date_from)], order="employee_id")
        employees = self.env["hr.employee"].search([("company_id", "=", company.id)])
        without_slip = employees - slips.employee_id
        missing_wage = without_slip.filtered(lambda e: e.sudo().version_id.wage <= 0)
        done = slips.filtered(lambda s: s.state == "done")
        bookable = "move_id" in self._fields
        return {
            "date_from": fields.Date.to_string(date_from),
            "date_to": fields.Date.to_string(date_to),
            "rows": [slip._algharb_row() for slip in slips],
            "totals": {key: sum(slips.mapped(key)) for key in
                       ("gross", "cnss_employee", "amo_employee", "ir", "net_paid", "employer_total", "total_cost")},
            "counts": {"draft": len(slips) - len(done), "done": len(done), "to_create": len(without_slip - missing_wage)},
            "missing_wage": missing_wage.mapped("name"),
            "can_book": bookable,
            "to_book": len(done.filtered(lambda s: not s["move_id"])) if bookable else 0,
            "entries": sorted(set(done.mapped("move_id.name"))) if bookable else [],
        }

    @api.model
    def algharb_generate_month(self, year, month):
        return len(self.generate_for_month(int(year), int(month)))

    @api.model
    def algharb_validate_month(self, year, month):
        date_from, _date_to = self._default_period(int(year), int(month))
        slips = self.search([("company_id", "=", self.env.company.id), ("date_from", "=", date_from), ("state", "=", "draft")])
        slips.action_validate()
        return len(slips)

    @api.model
    def algharb_book_month(self, year, month):
        if "move_id" not in self._fields:
            raise UserError(_("Install payroll accounting to book the payroll entry."))
        date_from, _date_to = self._default_period(int(year), int(month))
        slips = self.search([("company_id", "=", self.env.company.id), ("date_from", "=", date_from),
                             ("state", "=", "done"), ("move_id", "=", False)])
        if not slips:
            raise UserError(_("Validate the payslips of the month first."))
        slips.action_create_entry()
        return slips[:1].move_id.name

    def algharb_overtime_remove(self, entry_id):
        """Takes approved overtime off a draft payslip for good, e.g. hours that were not worked in the end."""
        self.ensure_one()
        self.overtime_entry_ids.filtered(lambda e: e.id == int(entry_id)).unlink()
        return True

    def algharb_detail(self):
        self.ensure_one()
        employee = self.employee_id.sudo()
        return {
            **self._algharb_row(),
            "date_from": fields.Date.to_string(self.date_from),
            "date_to": fields.Date.to_string(self.date_to),
            "cin": employee.identification_id or "",
            "cnss_number": employee.ssnid or "",
            "department": employee.department_id.name or "",
            "seniority_rate": self.seniority_rate,
            "employee_id": self.employee_id.id,
            "inputs": {key: self[key] for key in INPUT_FIELDS},
            "overtime": [{
                "id": entry.id, "date": fields.Date.to_string(entry.date), "hours_25": entry.hours_25,
                "hours_50": entry.hours_50, "hours_100": entry.hours_100,
            } for entry in self.overtime_entry_ids.sorted("date")],
            "amounts": {key: self[key] for key in AMOUNT_FIELDS},
            "lines": [{
                "id": line.id, "element_id": line.element_id.id, "element": line.element_id.name,
                "kind": line.element_id.kind, "per_day": line.element_id.per_day, "amount": line.amount,
                "days": line.days or 0, "ir_exempt": line.ir_exempt, "ir_excess": line.ir_excess,
                "cnss_excess": line.cnss_excess,
            } for line in self.line_ids],
            "repayments": [{
                "id": rep.id, "advance_id": rep.advance_id.id, "kind": rep.advance_id.kind,
                "date": fields.Date.to_string(rep.advance_id.date), "amount": rep.amount,
                "remaining": rep.advance_id.remaining,
            } for rep in self.repayment_ids],
            "elements": self.env["algharb.payroll.element"]._algharb_choices(self.company_id),
        }

    def algharb_set_inputs(self, vals):
        """Updates the variable elements of a draft payslip; the amounts are recomputed by the payslip itself."""
        self.ensure_one()
        if self.state != "draft":
            raise UserError(_("A validated payslip cannot be modified. Reset it to draft first."))
        clean = {}
        for key in INPUT_FIELDS:
            if key in vals and vals[key] is not None:
                value = float(vals[key])
                if value < 0:
                    raise UserError(_("Amounts and hours cannot be negative."))
                clean[key] = int(value) if key in ("dependents", "cnss_days") else value
        for key in ("cimr_rate", "cimr_employer_rate"):
            if key in clean and clean[key] > 0.3:
                raise UserError(_("CIMR rates are a share of the gross, at most 30%."))
        absence = {"unpaid_hours", "sick_hours"} & set(clean)
        if absence and "cnss_days" not in vals:
            hours = clean.get("unpaid_hours", self.unpaid_hours) + clean.get("sick_hours", self.sick_hours)
            clean["cnss_days"] = declared_days(hours)
        self.write(clean)
        return self.algharb_detail()

    def algharb_validate(self):
        self.action_validate()
        return True

    def algharb_reset(self):
        self.action_draft()
        return True
