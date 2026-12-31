from odoo import fields, models


class AlgharbExpenseClaim(models.Model):
    """Professional expenses an employee paid and is owed back with their pay. It is not wages: it stays out of
    the CNSS, AMO and IR bases and is only added to what the payslip pays."""
    _name = "algharb.expense.claim"
    _inherit = "algharb.payroll.addition"
    _description = "Expense Reimbursement"

    currency_id = fields.Many2one(related="company_id.currency_id")
    amount = fields.Monetary(string="Amount", required=True)

    _amount_positive = models.Constraint("CHECK(amount > 0)", "The amount must be positive.")
