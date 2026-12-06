import calendar
from datetime import date

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..lib.ma_payroll import FAMILY_MAX_PERSONS, compute_payslip

_RESULT_FIELDS = (
    "cnss_employee",
    "amo_employee",
    "frais_pro",
    "net_taxable",
    "ir",
    "net",
    "employer_cnss",
    "employer_amo",
    "employer_family",
    "employer_tfp",
)


class AlgharbPayslip(models.Model):
    _name = "algharb.payslip"
    _description = "Moroccan Payslip"
    _inherit = ["mail.thread"]
    _order = "date_from desc, employee_id"

    name = fields.Char(compute="_compute_name", store=True)
    employee_id = fields.Many2one(
        "hr.employee", string="Employee", required=True, index=True, tracking=True,
        domain="[('company_id', 'in', (False, company_id))]",
    )
    company_id = fields.Many2one(
        "res.company", string="Company", required=True, default=lambda self: self.env.company,
    )
    currency_id = fields.Many2one(related="company_id.currency_id")
    date_from = fields.Date(string="From", required=True, default=lambda self: self._default_period()[0])
    date_to = fields.Date(string="To", required=True, default=lambda self: self._default_period()[1])
    state = fields.Selection(
        [("draft", "Draft"), ("done", "Validated")], default="draft", required=True, tracking=True,
    )

    # Inputs, taken from the employee when the payslip is created.
    identification_id = fields.Char(string="CIN", related="employee_id.identification_id")
    cnss_number = fields.Char(string="CNSS Number", related="employee_id.ssnid")
    gross = fields.Monetary(string="Gross Salary", tracking=True)
    cnss_days = fields.Integer(
        string="Days Declared", default=26, tracking=True,
        help="Days worked declared to the CNSS (26 at most for a full month).",
    )
    dependents = fields.Integer(
        string="Dependents", tracking=True,
        help="Spouse and children giving right to the family deduction (6 at most).",
    )

    # Employee deductions.
    cnss_employee = fields.Monetary(string="CNSS (employee)", compute="_compute_amounts", store=True)
    amo_employee = fields.Monetary(string="AMO (employee)", compute="_compute_amounts", store=True)
    frais_pro = fields.Monetary(string="Professional Expenses", compute="_compute_amounts", store=True)
    net_taxable = fields.Monetary(string="Net Taxable Income", compute="_compute_amounts", store=True)
    ir = fields.Monetary(string="Income Tax (IR)", compute="_compute_amounts", store=True)
    net = fields.Monetary(string="Net Salary", compute="_compute_amounts", store=True)

    # Employer contributions.
    employer_cnss = fields.Monetary(string="CNSS (employer)", compute="_compute_amounts", store=True)
    employer_amo = fields.Monetary(string="AMO (employer)", compute="_compute_amounts", store=True)
    employer_family = fields.Monetary(string="Family Allowances", compute="_compute_amounts", store=True)
    employer_tfp = fields.Monetary(string="Vocational Training Tax", compute="_compute_amounts", store=True)
    employer_total = fields.Monetary(string="Employer Charges", compute="_compute_amounts", store=True)
    total_cost = fields.Monetary(string="Total Cost", compute="_compute_amounts", store=True)

    _employee_period_uniq = models.Constraint(
        "UNIQUE(employee_id, date_from)",
        "An employee can only have one payslip per period.",
    )

    @api.model
    def _default_period(self, year=None, month=None):
        today = fields.Date.context_today(self)
        year, month = year or today.year, month or today.month
        return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])

    @api.depends("employee_id", "date_from")
    def _compute_name(self):
        for slip in self:
            period = slip.date_from.strftime("%Y/%m") if slip.date_from else ""
            slip.name = " - ".join(filter(None, [slip.employee_id.name, period]))

    @api.depends("gross", "dependents")
    def _compute_amounts(self):
        for slip in self:
            result = compute_payslip(slip.gross or 0, slip.dependents or 0)
            for fname in _RESULT_FIELDS:
                slip[fname] = float(getattr(result, fname))
            slip.employer_total = float(result.employer_charges)
            slip.total_cost = float(result.gross + result.employer_charges)

    @api.model
    def _employee_inputs(self, employee):
        """Gross wage and dependents from the employee's current contract version.

        The wage is only readable by HR managers, who are the only users allowed
        to manage payslips, so sudo() just avoids field-level group checks.
        """
        version = employee.sudo().version_id
        dependents = version.children + (1 if version.marital == "married" else 0)
        return {
            "gross": version.wage,
            "dependents": min(dependents, FAMILY_MAX_PERSONS),
        }

    @api.onchange("employee_id")
    def _onchange_employee_id(self):
        if self.employee_id:
            self.update(self._employee_inputs(self.employee_id))

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("employee_id") and "gross" not in vals:
                employee = self.env["hr.employee"].browse(vals["employee_id"])
                inputs = self._employee_inputs(employee)
                vals.setdefault("gross", inputs["gross"])
                vals.setdefault("dependents", inputs["dependents"])
        return super().create(vals_list)

    @api.constrains("gross", "dependents", "cnss_days", "date_from", "date_to")
    def _check_values(self):
        for slip in self:
            if slip.gross < 0:
                raise ValidationError(self.env._("The gross salary cannot be negative."))
            if not 0 <= slip.dependents <= FAMILY_MAX_PERSONS:
                raise ValidationError(
                    self.env._("Dependents must be between 0 and %(max)s.", max=FAMILY_MAX_PERSONS)
                )
            if not 0 <= slip.cnss_days <= 26:
                raise ValidationError(self.env._("Days declared must be between 0 and 26."))
            if slip.date_to < slip.date_from:
                raise ValidationError(self.env._("The period end must be after its start."))

    def write(self, vals):
        locked = set(vals) - {"state", "message_main_attachment_id"}
        if locked and any(slip.state == "done" for slip in self):
            raise UserError(self.env._("A validated payslip cannot be modified. Reset it to draft first."))
        return super().write(vals)

    def unlink(self):
        if any(slip.state == "done" for slip in self):
            raise UserError(self.env._("A validated payslip cannot be deleted."))
        return super().unlink()

    def action_validate(self):
        self.write({"state": "done"})

    def action_draft(self):
        self.write({"state": "draft"})

    @api.model
    def generate_for_month(self, year, month):
        """Create draft payslips for every active employee with a wage.

        Employees who already have a payslip for the month are skipped, so the
        call can be repeated safely. Returns the ids of the new payslips.
        """
        date_from, date_to = self._default_period(int(year), int(month))
        company = self.env.company
        employees = self.env["hr.employee"].search([("company_id", "=", company.id)])
        existing = self.search([
            ("employee_id", "in", employees.ids), ("date_from", "=", date_from),
        ]).employee_id
        vals_list = []
        for employee in employees - existing:
            inputs = self._employee_inputs(employee)
            if inputs["gross"] <= 0:
                continue
            vals_list.append({
                "employee_id": employee.id,
                "company_id": company.id,
                "date_from": date_from,
                "date_to": date_to,
                **inputs,
            })
        return self.create(vals_list).ids
