from odoo import api, models
from odoo.exceptions import AccessError, UserError


class ResCompany(models.Model):
    _inherit = "res.company"

    @api.model
    def algharb_approval_settings(self):
        company = self.env.company
        return {
            "enabled": company.po_double_validation == "two_step",
            "amount": company.po_double_validation_amount,
            "canEdit": self.env.user.has_group("purchase.group_purchase_manager"),
        }

    @api.model
    def algharb_set_approval(self, enabled, amount=0.0):
        """Turns approval of purchase orders on or off, with the amount (incl. VAT) from which it applies."""
        if not self.env.user.has_group("purchase.group_purchase_manager"):
            raise AccessError(self.env._("Only purchase managers can change the approval rule."))
        amount = float(amount or 0)
        if enabled and amount <= 0:
            raise UserError(self.env._("Enter the amount from which orders need approval."))
        values = {"po_double_validation": "two_step" if enabled else "one_step"}
        if enabled:
            values["po_double_validation_amount"] = amount
        self.env.company.sudo().write(values)
        return self.algharb_approval_settings()
