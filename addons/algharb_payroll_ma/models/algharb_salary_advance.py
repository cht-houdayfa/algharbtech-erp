from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..lib.ma_payroll import installment_due, loan_ceiling


class AlgharbSalaryAdvance(models.Model):
    """A salary advance or a loan to an employee, repaid by monthly instalments taken from the net pay."""
    _name = "algharb.salary.advance"
    _description = "Salary Advance or Loan"
    _inherit = ["mail.thread"]
    _order = "date desc, id desc"

    name = fields.Char(compute="_compute_name", store=True)
    employee_id = fields.Many2one(
        "hr.employee", string="Employee", required=True, index=True, tracking=True,
        domain="[('company_id', 'in', (False, company_id))]",
    )
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    kind = fields.Selection(
        [("advance", "Salary advance"), ("loan", "Loan")], string="Kind", required=True, default="advance",
        tracking=True,
    )
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today, tracking=True)
    start_month = fields.Date(
        string="First Repayment", required=True, tracking=True,
        help="First day of the month of the first instalment.",
    )
    amount = fields.Monetary(string="Amount", required=True, tracking=True)
    installment = fields.Monetary(string="Monthly Instalment", required=True, tracking=True)
    note = fields.Char(string="Note")
    repayment_ids = fields.One2many("algharb.payslip.repayment", "advance_id", string="Repayments")
    repaid = fields.Monetary(string="Repaid", compute="_compute_repaid", store=True)
    remaining = fields.Monetary(string="Remaining", compute="_compute_repaid", store=True)
    state = fields.Selection(
        [("running", "Running"), ("done", "Repaid")], compute="_compute_repaid", store=True, string="Status",
    )

    @api.depends("employee_id", "kind", "date")
    def _compute_name(self):
        labels = dict(self._fields["kind"]._description_selection(self.env))
        for advance in self:
            advance.name = " - ".join(filter(None, [
                labels.get(advance.kind), advance.employee_id.name,
                advance.date.strftime("%d/%m/%Y") if advance.date else "",
            ]))

    @api.depends("amount", "repayment_ids.amount", "repayment_ids.payslip_id.state")
    def _compute_repaid(self):
        for advance in self:
            repaid = sum(advance.repayment_ids.filtered(lambda r: r.payslip_id.state == "done").mapped("amount"))
            advance.repaid = repaid
            advance.remaining = advance.amount - repaid
            advance.state = "done" if advance.currency_id.compare_amounts(advance.remaining, 0) <= 0 else "running"

    @api.constrains("amount", "installment", "start_month", "date")
    def _check_values(self):
        for advance in self:
            if advance.amount <= 0 or advance.installment <= 0:
                raise ValidationError(self.env._("The amount and the instalment must be positive."))
            if advance.installment > advance.amount:
                raise ValidationError(self.env._("The instalment cannot exceed the amount."))

    @api.constrains("kind", "amount", "installment", "employee_id", "company_id")
    def _check_loan_ceiling(self):
        """All the running loans of an employee together take at most a tenth of the wage. A salary advance is
        not a loan and has no such limit."""
        for advance in self.filtered(lambda a: a.kind == "loan" and a.state == "running"):
            wage = advance.employee_id.sudo().version_id.wage
            if not wage:
                continue
            loans = self.sudo().search([
                ("employee_id", "=", advance.employee_id.id), ("company_id", "=", advance.company_id.id),
                ("kind", "=", "loan"), ("state", "=", "running")])
            monthly = sum(installment_due(a.installment, a.remaining) for a in loans)
            ceiling = loan_ceiling(wage)
            if monthly > ceiling:
                raise ValidationError(self.env._(
                    "Loan repayments cannot exceed a tenth of the wage (Labour Code art. 386): at most %(max)s a "
                    "month, and this would make %(monthly)s.",
                    max=advance.currency_id.format(float(ceiling)),
                    monthly=advance.currency_id.format(float(monthly))))

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            start = fields.Date.to_date(vals.get("start_month")) if vals.get("start_month") else None
            if start:
                vals["start_month"] = start.replace(day=1)
        advances = super().create(vals_list)
        advances._algharb_add_to_drafts()
        return advances

    def write(self, vals):
        if any(a.repayment_ids.filtered(lambda r: r.payslip_id.state == "done") for a in self) and \
                {"employee_id", "amount", "company_id"} & set(vals):
            raise UserError(self.env._("An advance already partly repaid cannot change employee or amount."))
        if vals.get("start_month"):
            vals["start_month"] = fields.Date.to_date(vals["start_month"]).replace(day=1)
        return super().write(vals)

    def unlink(self):
        if self.repayment_ids.filtered(lambda r: r.payslip_id.state == "done"):
            raise UserError(self.env._("An advance already partly repaid cannot be deleted."))
        self.repayment_ids.unlink()
        return super().unlink()

    def _pending(self, exclude=None):
        """What is left once the draft payslips' instalments are taken off too."""
        self.ensure_one()
        drafts = self.repayment_ids.filtered(lambda r: r.payslip_id.state == "draft" and r.payslip_id != exclude)
        return self.remaining - sum(drafts.mapped("amount"))

    def _algharb_add_to_drafts(self):
        """Adds the instalment to the draft payslips already created for the months repaid."""
        for advance in self:
            slips = self.env["algharb.payslip"].search([
                ("employee_id", "=", advance.employee_id.id), ("state", "=", "draft"),
                ("date_from", ">=", advance.start_month),
            ], order="date_from")
            for slip in slips:
                slip._algharb_add_repayments(advance)

    @api.model
    def _algharb_due_for(self, slip):
        return self.search([
            ("employee_id", "=", slip.employee_id.id), ("company_id", "=", slip.company_id.id),
            ("state", "=", "running"), ("start_month", "<=", slip.date_from),
        ], order="date, id")


class AlgharbPayslipRepayment(models.Model):
    _name = "algharb.payslip.repayment"
    _description = "Advance Repayment"
    _order = "payslip_id, id"

    payslip_id = fields.Many2one("algharb.payslip", required=True, ondelete="cascade", index=True)
    advance_id = fields.Many2one("algharb.salary.advance", required=True, ondelete="restrict", index=True)
    currency_id = fields.Many2one(related="payslip_id.currency_id")
    amount = fields.Monetary(string="Amount")

    _payslip_advance_uniq = models.Constraint(
        "UNIQUE(payslip_id, advance_id)", "An advance is repaid once per payslip.",
    )

    @api.constrains("amount")
    def _check_amount(self):
        for line in self:
            if line.amount < 0:
                raise ValidationError(self.env._("A repayment cannot be negative."))
            if line.currency_id.compare_amounts(line.amount, line.advance_id._pending(exclude=line.payslip_id)) > 0:
                raise ValidationError(self.env._("The repayment exceeds what is left to repay."))

    @api.model_create_multi
    def create(self, vals_list):
        lines = super().create(vals_list)
        lines.payslip_id._algharb_check_draft()
        return lines

    def write(self, vals):
        self.payslip_id._algharb_check_draft()
        return super().write(vals)

    def unlink(self):
        self.payslip_id._algharb_check_draft()
        return super().unlink()

