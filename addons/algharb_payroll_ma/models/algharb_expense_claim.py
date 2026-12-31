from odoo import api, fields, models
from odoo.exceptions import UserError


class AlgharbExpenseClaim(models.Model):
    """Professional expenses an employee paid and is owed back with their pay. It is not wages: it stays out of
    the CNSS, AMO and IR bases and is only added to what the payslip pays."""
    _name = "algharb.expense.claim"
    _description = "Expense Reimbursement"
    _order = "date desc, id desc"

    name = fields.Char(string="Reference", required=True)
    employee_id = fields.Many2one("hr.employee", string="Employee", required=True, index=True, ondelete="restrict")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today)
    amount = fields.Monetary(string="Amount", required=True)
    payslip_id = fields.Many2one("algharb.payslip", string="Paid With", ondelete="set null", index=True, copy=False)

    _amount_positive = models.Constraint("CHECK(amount > 0)", "The amount must be positive.")

    def _algharb_check_free(self, payslips):
        if any(slip.state == "done" for slip in payslips):
            raise UserError(self.env._("A validated payslip cannot be modified. Reset it to draft first."))

    @api.model_create_multi
    def create(self, vals_list):
        claims = super().create(vals_list)
        claims._algharb_check_free(claims.payslip_id)
        claims._algharb_add_to_drafts()
        return claims

    def write(self, vals):
        self._algharb_check_free(self.payslip_id)
        if vals.get("payslip_id"):
            self._algharb_check_free(self.env["algharb.payslip"].browse(vals["payslip_id"]))
        return super().write(vals)

    def unlink(self):
        self._algharb_check_free(self.payslip_id)
        return super().unlink()

    def _algharb_add_to_drafts(self):
        """Puts each claim on the earliest draft payslip that ends on or after its date, if there is one."""
        for claim in self.filtered(lambda c: not c.payslip_id):
            slip = self.env["algharb.payslip"].sudo().search([
                ("employee_id", "=", claim.employee_id.id), ("company_id", "=", claim.company_id.id),
                ("state", "=", "draft"), ("date_to", ">=", claim.date),
            ], order="date_from", limit=1)
            if slip:
                claim.payslip_id = slip

    @api.model
    def _algharb_claim_for(self, slip):
        """A new payslip takes the claims still owed."""
        self.sudo().search([
            ("employee_id", "=", slip.employee_id.id), ("company_id", "=", slip.company_id.id),
            ("payslip_id", "=", False), ("date", "<=", slip.date_to),
        ]).write({"payslip_id": slip.id})
