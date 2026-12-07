from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import html_escape


class PurchaseOrder(models.Model):
    _inherit = "purchase.order"

    @api.model
    def algharb_approvals(self):
        """Orders waiting for approval, oldest first, and whether the user may decide on them."""
        orders = self.search([("state", "=", "to approve")], order="date_order asc, id asc", limit=100)
        manager = self.env.user.has_group("purchase.group_purchase_manager")
        return {
            "canApprove": manager,
            "orders": [{
                "id": o.id,
                "name": o.name,
                "supplier": o.partner_id.display_name,
                "total": o.amount_total,
                "requestedBy": o.user_id.name or o.create_uid.name or "",
                "date": fields.Date.to_string(o.date_order.date()) if o.date_order else False,
                "lines": len(o.order_line.filtered(lambda line: not line.display_type)),
            } for o in orders],
        }

    def _algharb_check_decision(self):
        if not self.env.user.has_group("purchase.group_purchase_manager"):
            raise AccessError(self.env._("Only purchase managers can approve or reject purchase orders."))
        if self.filtered(lambda o: o.state != "to approve"):
            raise UserError(self.env._("Only orders waiting for approval can be approved or rejected."))

    def algharb_approve(self):
        self._algharb_check_decision()
        self.button_approve()
        self.message_post(body=self.env._("Approved by %s.", self.env.user.name))
        return self.mapped("name")

    def algharb_reject(self, reason=""):
        self._algharb_check_decision()
        reason = (reason or "").strip()[:1000]
        self.button_cancel()
        body = self.env._("Rejected by %s.", self.env.user.name)
        if reason:
            body = f"{body} {reason}"
        self.message_post(body=html_escape(body))
        return self.mapped("name")
