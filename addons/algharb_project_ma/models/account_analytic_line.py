from odoo import fields, models


class AccountAnalyticLine(models.Model):
    _inherit = "account.analytic.line"

    algharb_invoice_id = fields.Many2one("account.move", string="Invoiced on", copy=False, index="btree_not_null",
                                         ondelete="set null", help="Customer invoice this time was billed on.")

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "date": fields.Date.to_string(self.date), "hours": self.unit_amount,
            "employee": self.employee_id.name or "", "task": {"id": self.task_id.id, "name": self.task_id.name} if self.task_id else False,
            "description": self.name if self.name and self.name != "/" else "",
            "cost": -self.amount,
            "invoice": {"id": self.algharb_invoice_id.id, "name": self.algharb_invoice_id.name or ""}
            if self.algharb_invoice_id and self.algharb_invoice_id.state != "cancel" else False,
        }
