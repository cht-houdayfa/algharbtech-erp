from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import html_escape


class PurchaseOrder(models.Model):
    _inherit = "purchase.order"

    def write(self, vals):
        waiting_before = self.filtered(lambda o: o.state == "to approve") if "state" in vals else self.browse()
        res = super().write(vals)
        if vals.get("state") == "to approve":
            (self - waiting_before)._algharb_notify_waiting()
        return res

    def _algharb_notify_waiting(self):
        """Tells the company's purchase managers (not the one who asked) that orders wait for them."""
        managers = self.env.ref("purchase.group_purchase_manager").sudo().all_user_ids.filtered(lambda u: not u.share)
        Push = self.env["algharb.push"]
        for order in self:
            users = managers.filtered(lambda u, o=order: o.company_id in u.company_ids) - self.env.user
            name, supplier, total = order.name, order.partner_id.display_name, order.amount_total
            currency = order.currency_id
            Push._send(users, lambda env, name=name, supplier=supplier, total=total, currency=currency: (
                env._("Order waiting for approval"),
                env._("%(order)s, %(supplier)s: %(total)s", order=name, supplier=supplier,
                      total=currency.with_env(env).format(total) if currency else total),
            ), "/approvals", tag="approvals")

    def _algharb_notify_decision(self, approved):
        """Tells whoever asked for the order that it was approved or rejected."""
        Push = self.env["algharb.push"]
        for order in self:
            buyer = (order.user_id or order.create_uid) - self.env.user
            name = order.name
            Push._send(buyer, lambda env, name=name: (
                env._("Order approved") if approved else env._("Order rejected"),
                env._("%(order)s was approved: it can be sent to the supplier.", order=name) if approved
                else env._("%(order)s was rejected.", order=name),
            ), f"/purchases/orders/{order.id}", tag=f"po-{order.id}")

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
        self._algharb_notify_decision(True)
        return self.mapped("name")

    def algharb_reject(self, reason=""):
        self._algharb_check_decision()
        reason = (reason or "").strip()[:1000]
        self.button_cancel()
        body = self.env._("Rejected by %s.", self.env.user.name)
        if reason:
            body = f"{body} {reason}"
        self.message_post(body=html_escape(body))
        self._algharb_notify_decision(False)
        return self.mapped("name")
