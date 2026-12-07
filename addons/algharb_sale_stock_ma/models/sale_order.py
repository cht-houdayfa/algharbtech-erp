from odoo import fields, models
from odoo.exceptions import UserError


class SaleOrder(models.Model):
    _inherit = "sale.order"

    def _algharb_open_deliveries(self):
        return self.picking_ids.filtered(
            lambda p: p.picking_type_code == "outgoing" and p.state not in ("done", "cancel"))

    def algharb_deliveries(self):
        """Outgoing deliveries of the order with their lines, for the frontend order page."""
        self.ensure_one()
        result = []
        for picking in self.picking_ids.filtered(lambda p: p.picking_type_code == "outgoing").sorted("id"):
            result.append({
                "id": picking.id,
                "name": picking.name,
                "state": picking.state,
                "date": fields.Datetime.to_string(picking.date_done or picking.scheduled_date),
                "lines": [{
                    "product": move.product_id.display_name,
                    "qty": move.product_uom_qty,
                    "done": move.quantity if picking.state == "done" else 0.0,
                    "available": move.product_id.qty_available,
                    "uom": move.product_uom.name,
                } for move in picking.move_ids.filtered(lambda m: m.state != "cancel")],
            })
        return result

    def algharb_validate_delivery(self):
        """Delivers everything still to deliver on the order, in full, and returns the delivery names.

        Stock may go below zero when the shelves hold less than the system thinks: the delivery is what
        left the warehouse, the count on the inventory screen corrects the rest.
        """
        self.ensure_one()
        pickings = self._algharb_open_deliveries()
        if not pickings:
            raise UserError(self.env._("There is nothing left to deliver on this order."))
        for picking in pickings:
            if picking.state == "draft":
                picking.action_confirm()
            picking.action_assign()
            for move in picking.move_ids.filtered(lambda m: m.state not in ("done", "cancel")):
                move.quantity = move.product_uom_qty
                move.picked = True
        result = pickings.with_context(skip_backorder=True, skip_sms=True, cancel_backorder=True).button_validate()
        if isinstance(result, dict) and pickings.filtered(lambda p: p.state != "done"):
            raise UserError(self.env._("The delivery needs a decision in Odoo (%s).", result.get("name") or ""))
        return pickings.mapped("name")
