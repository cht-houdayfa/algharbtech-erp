import calendar
from datetime import date

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..lib.ma_payroll import (
    FAMILY_MAX_PERSONS, build_gross, compute_payslip, contribution, declared_days, installment_due, seniority_rate,
    seniority_years,
)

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
    base_salary = fields.Monetary(string="Base Salary", tracking=True)
    seniority_rate = fields.Float(
        string="Seniority Bonus Rate", digits=(4, 4), tracking=True,
        help="5% after 2 years of service, 10% after 5, 15% after 12, 20% after 20 and 25% after 25 "
        "(Labour Code art. 350). Filled from the employee's seniority date.",
    )
    overtime_hours_25 = fields.Float(string="Overtime +25%", help="Hours on a working day between 6:00 and 21:00.")
    overtime_hours_50 = fields.Float(
        string="Overtime +50%", help="Hours on a working day between 21:00 and 6:00, or on the weekly rest day by day.",
    )
    overtime_hours_100 = fields.Float(string="Overtime +100%", help="Hours on the weekly rest day between 21:00 and 6:00.")
    bonuses = fields.Monetary(
        string="Taxable Bonuses", tracking=True,
        help="Other bonuses subject to CNSS, AMO and IR (performance, year-end...).",
    )
    allowances_exempt = fields.Monetary(
        string="Exempt Allowances", tracking=True,
        help="Allowances outside CNSS, AMO and IR within their legal caps, e.g. transport 500 MAD a month "
        "(750 outside the urban area), meal vouchers, representation for managers.",
    )
    paid_leave_days = fields.Float(
        string="Paid Leave Days", tracking=True,
        help="Paid time off taken in the period (annual leave, family events...). The salary is maintained.",
    )
    unpaid_hours = fields.Float(
        string="Unpaid Absence", tracking=True,
        help="Hours of unpaid leave or unjustified absence, withheld at the base salary / 191 h.",
    )
    sick_hours = fields.Float(
        string="Sick Leave", tracking=True,
        help="Hours of sick leave not maintained by the employer. They are withheld like an unpaid "
        "absence; the CNSS pays daily allowances from the 4th day of the sick leave.",
    )
    absence_amount = fields.Monetary(string="Absence Withheld", compute="_compute_gross", store=True)
    overtime_amount = fields.Monetary(string="Overtime", compute="_compute_gross", store=True)
    seniority_amount = fields.Monetary(string="Seniority Bonus", compute="_compute_gross", store=True)
    gross = fields.Monetary(string="Gross Salary", compute="_compute_gross", store=True)
    cnss_days = fields.Integer(
        string="Days Declared", default=26, tracking=True,
        help="Days worked declared to the CNSS (26 at most for a full month).",
    )
    dependents = fields.Integer(
        string="Dependents", tracking=True,
        help="Spouse and children giving right to the family deduction (6 at most).",
    )

    # Named bonuses and allowances, and what they add to each base.
    line_ids = fields.One2many("algharb.payslip.line", "payslip_id", string="Salary Elements")
    elements_taxable = fields.Monetary(
        string="Taxable Elements", compute="_compute_gross", store=True,
        help="Named bonuses, plus the part of exempt allowances over their IR cap.",
    )
    elements_exempt = fields.Monetary(
        string="Exempt Elements", compute="_compute_gross", store=True,
        help="Named allowances within their IR exemption cap.",
    )
    exempt_total = fields.Monetary(
        string="Exempt Pay", compute="_compute_gross", store=True,
        help="Allowances outside the IR: named ones within their caps and the other exempt allowances.",
    )
    cnss_base = fields.Monetary(
        string="Pay Subject to CNSS", compute="_compute_gross", store=True,
        help="Pay subject to CNSS, AMO, family allowances and vocational training tax.",
    )
    pay_total = fields.Monetary(string="Total Pay", compute="_compute_gross", store=True)

    # Retirement, complementary health insurance and advances, from the employee's file.
    cimr_rate = fields.Float(string="CIMR Rate (employee)", digits=(4, 4), tracking=True)
    cimr_employer_rate = fields.Float(string="CIMR Rate (employer)", digits=(4, 4), tracking=True)
    mutual_employee = fields.Monetary(string="Health Insurance (employee)", tracking=True)
    mutual_employer = fields.Monetary(string="Health Insurance (employer)", tracking=True)
    cimr_employee = fields.Monetary(string="CIMR (employee)", compute="_compute_amounts", store=True)
    cimr_employer = fields.Monetary(string="CIMR (employer)", compute="_compute_amounts", store=True)
    repayment_ids = fields.One2many("algharb.payslip.repayment", "payslip_id", string="Advance Repayments")
    repayment_total = fields.Monetary(string="Advances Repaid", compute="_compute_amounts", store=True)
    expense_ids = fields.One2many("algharb.expense.claim", "payslip_id", string="Expense Claims")
    overtime_entry_ids = fields.One2many("algharb.overtime.entry", "payslip_id", string="Approved Overtime")
    expense_total = fields.Monetary(string="Expenses Reimbursed", compute="_compute_amounts", store=True)

    # Employee deductions.
    cnss_employee = fields.Monetary(string="CNSS (employee)", compute="_compute_amounts", store=True)
    amo_employee = fields.Monetary(string="AMO (employee)", compute="_compute_amounts", store=True)
    frais_pro = fields.Monetary(string="Professional Expenses", compute="_compute_amounts", store=True)
    net_taxable = fields.Monetary(string="Net Taxable Income", compute="_compute_amounts", store=True)
    ir = fields.Monetary(string="Income Tax (IR)", compute="_compute_amounts", store=True)
    net = fields.Monetary(string="Net Salary", compute="_compute_amounts", store=True)
    net_paid = fields.Monetary(string="Net to Pay", compute="_compute_amounts", store=True)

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

    @api.depends("base_salary", "seniority_rate", "overtime_hours_25", "overtime_hours_50",
                 "overtime_hours_100", "bonuses", "unpaid_hours", "sick_hours", "allowances_exempt",
                 "line_ids.amount", "line_ids.days", "line_ids.element_id", "cnss_days",
                 "overtime_entry_ids.hours_25", "overtime_entry_ids.hours_50", "overtime_entry_ids.hours_100")
    def _compute_gross(self):
        for slip in self:
            approved = slip.overtime_entry_ids
            result = build_gross(
                slip.base_salary, slip.seniority_rate,
                {"25": slip.overtime_hours_25 + sum(approved.mapped("hours_25")),
                 "50": slip.overtime_hours_50 + sum(approved.mapped("hours_50")),
                 "100": slip.overtime_hours_100 + sum(approved.mapped("hours_100"))},
                slip.bonuses, slip.unpaid_hours + slip.sick_hours,
            )
            taxable = slip.line_ids.filtered(lambda l: l.element_id.kind == "taxable")
            exempt = slip.line_ids - taxable
            named = sum(taxable.mapped("amount"))
            ir_excess = sum(exempt.mapped("ir_excess"))
            cnss_excess = sum(exempt.mapped("cnss_excess"))
            slip.absence_amount = float(result.absence)
            slip.overtime_amount = float(result.overtime)
            slip.seniority_amount = float(result.seniority)
            slip.elements_taxable = named + ir_excess
            slip.elements_exempt = sum(exempt.mapped("ir_exempt"))
            slip.exempt_total = slip.elements_exempt + slip.allowances_exempt
            slip.gross = float(result.gross) + named + ir_excess
            slip.cnss_base = float(result.gross) + named + cnss_excess
            slip.pay_total = slip.gross + slip.exempt_total

    @api.depends("gross", "cnss_base", "pay_total", "dependents", "cimr_rate", "cimr_employer_rate",
                 "mutual_employee", "mutual_employer", "repayment_ids.amount", "expense_ids.amount", "date_from")
    def _compute_amounts(self):
        for slip in self:
            cimr = contribution(slip.gross, slip.cimr_rate)
            result = compute_payslip(
                slip.gross or 0, slip.dependents or 0, social_base=slip.cnss_base or 0,
                deductible=cimr + contribution(slip.mutual_employee, 1),
                year=(slip.date_from or fields.Date.context_today(slip)).year,
            )
            for fname in _RESULT_FIELDS:
                slip[fname] = float(getattr(result, fname))
            slip.cimr_employee = float(cimr)
            slip.cimr_employer = float(contribution(slip.gross, slip.cimr_employer_rate))
            slip.repayment_total = sum(slip.repayment_ids.mapped("amount"))
            slip.expense_total = sum(slip.expense_ids.mapped("amount"))
            slip.employer_total = float(result.employer_charges)
            slip.net_paid = (float(result.net) + slip.exempt_total - slip.cimr_employee - slip.mutual_employee
                             - slip.repayment_total + slip.expense_total)
            slip.total_cost = (slip.pay_total + slip.employer_total + slip.cimr_employer + slip.mutual_employer)

    @api.model
    def _employee_inputs(self, employee, date_to=None, date_from=None):
        """Base wage, seniority rate and dependents from the employee's current contract version.

        Other modules extend it, e.g. to read the time off of the period.

        The wage is only readable by HR managers, who are the only users allowed
        to manage payslips, so sudo() just avoids field-level group checks.
        """
        version = employee.sudo().version_id
        dependents = version.children + (1 if version.marital == "married" else 0)
        on = date_to or self._default_period()[1]
        years = seniority_years(employee.sudo()._algharb_seniority_start(), on)
        emp = employee.sudo()
        return {
            "base_salary": version.wage,
            "seniority_rate": float(seniority_rate(years)),
            "dependents": min(dependents, FAMILY_MAX_PERSONS),
            "cimr_rate": emp.ma_cimr_rate,
            "cimr_employer_rate": emp.ma_cimr_employer_rate,
            "mutual_employee": emp.ma_mutual_employee,
            "mutual_employer": emp.ma_mutual_employer,
            "line_ids": [fields.Command.create({"element_id": rec.element_id.id, "amount": rec.amount})
                         for rec in emp.algharb_element_ids],
        }

    @api.onchange("employee_id")
    def _onchange_employee_id(self):
        if self.employee_id:
            self.update(self._employee_inputs(self.employee_id, self.date_to, self.date_from))

    @api.onchange("unpaid_hours", "sick_hours")
    def _onchange_absence(self):
        self.cnss_days = declared_days(self.unpaid_hours + self.sick_hours)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("employee_id"):
                employee = self.env["hr.employee"].browse(vals["employee_id"])
                date_to = fields.Date.to_date(vals.get("date_to"))
                date_from = fields.Date.to_date(vals.get("date_from"))
                for key, value in self._employee_inputs(employee, date_to, date_from).items():
                    vals.setdefault(key, value)
        slips = super().create(vals_list)
        for slip in slips:
            for advance in self.env["algharb.salary.advance"]._algharb_due_for(slip):
                slip._algharb_add_repayments(advance)
            self.env["algharb.expense.claim"]._algharb_claim_for(slip)
            self.env["algharb.overtime.entry"]._algharb_claim_for(slip)
        return slips

    def _algharb_add_repayments(self, advance):
        """Adds the month's instalment of an advance, once."""
        self.ensure_one()
        if self.state != "draft" or advance in self.repayment_ids.advance_id:
            return
        due = installment_due(advance.installment, advance._pending(exclude=self))
        if due > 0:
            self.env["algharb.payslip.repayment"].create({
                "payslip_id": self.id, "advance_id": advance.id, "amount": float(due),
            })

    def _algharb_check_draft(self):
        if any(slip.state == "done" for slip in self):
            raise UserError(self.env._("A validated payslip cannot be modified. Reset it to draft first."))

    @api.constrains("base_salary", "bonuses", "allowances_exempt", "overtime_hours_25", "overtime_hours_50",
                    "overtime_hours_100", "paid_leave_days", "unpaid_hours", "sick_hours", "seniority_rate",
                    "dependents", "cnss_days", "date_from", "date_to", "cimr_rate", "cimr_employer_rate",
                    "mutual_employee", "mutual_employer")
    def _check_values(self):
        for slip in self:
            amounts = (slip.base_salary, slip.bonuses, slip.allowances_exempt, slip.overtime_hours_25,
                       slip.overtime_hours_50, slip.overtime_hours_100, slip.paid_leave_days,
                       slip.unpaid_hours, slip.sick_hours, slip.mutual_employee, slip.mutual_employer)
            if not (0 <= slip.cimr_rate <= 0.2 and 0 <= slip.cimr_employer_rate <= 0.3):
                raise ValidationError(self.env._("CIMR rates must be between 0% and 20% (employee) "
                                                 "and 30% (employer)."))
            if any(a < 0 for a in amounts):
                raise ValidationError(self.env._("Salary amounts, hours and days cannot be negative."))
            if not 0 <= slip.seniority_rate <= 0.25:
                raise ValidationError(self.env._("The seniority bonus rate must be between 0% and 25%."))
            if not 0 <= slip.dependents <= FAMILY_MAX_PERSONS:
                raise ValidationError(
                    self.env._("Dependents must be between 0 and %(max)s.", max=FAMILY_MAX_PERSONS)
                )
            if not 0 <= slip.cnss_days <= 26:
                raise ValidationError(self.env._("Days declared must be between 0 and 26."))
            if slip.date_to < slip.date_from:
                raise ValidationError(self.env._("The period end must be after its start."))

    def _algharb_unlocked_fields(self):
        """Fields that may still change on a validated payslip."""
        return {"state", "message_main_attachment_id"}

    def write(self, vals):
        locked = set(vals) - self._algharb_unlocked_fields()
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
        self._compute_amounts()  # with the tax rules of the year, if they changed since

    @api.model
    def _algharb_recompute_drafts(self, date_from):
        """Applies new tax rules to the draft payslips from a date. Validated ones stay as they were paid."""
        self.search([("state", "=", "draft"), ("date_from", ">=", date_from)])._compute_amounts()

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
            inputs = self._employee_inputs(employee, date_to, date_from)
            if inputs["base_salary"] <= 0:
                continue
            vals_list.append({
                "employee_id": employee.id,
                "company_id": company.id,
                "date_from": date_from,
                "date_to": date_to,
                **inputs,
            })
        return self.create(vals_list).ids
