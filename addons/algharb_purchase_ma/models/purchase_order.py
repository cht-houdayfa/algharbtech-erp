import re

from odoo import api, fields, models
from odoo.exceptions import UserError

DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class PurchaseOrder(models.Model):
    _inherit = "purchase.order"

    @api.model
    def algharb_frontend_product(self):
        """Product used for the free-text lines of purchase orders typed in the web frontend."""
        product = self.env.ref("algharb_purchase_ma.product_purchase_line", raise_if_not_found=False)
        if not product:
            raise UserError(self.env._("The product for frontend lines is missing. Update the Algharb Purchases module."))
        return product.id

    def algharb_receipts(self):
        """Incoming receipts of the order with their lines, for the frontend order page."""
        self.ensure_one()
        result = []
        for picking in self.picking_ids.filtered(lambda p: p.picking_type_code == "incoming").sorted("id"):
            result.append({
                "id": picking.id,
                "name": picking.name,
                "state": picking.state,
                "date": fields.Datetime.to_string(picking.date_done or picking.scheduled_date),
                "lines": [{
                    "product": move.product_id.display_name,
                    "qty": move.product_uom_qty,
                    "done": move.quantity if picking.state == "done" else 0.0,
                    "uom": move.product_uom.name,
                } for move in picking.move_ids.filtered(lambda m: m.state != "cancel")],
            })
        return result

    def algharb_validate_receipt(self):
        """Receives everything still expected on the order, in full; returns the receipt names."""
        self.ensure_one()
        pickings = self.picking_ids.filtered(
            lambda p: p.picking_type_code == "incoming" and p.state not in ("done", "cancel"))
        if not pickings:
            raise UserError(self.env._("There is nothing left to receive on this order."))
        for picking in pickings:
            if picking.state == "draft":
                picking.action_confirm()
            for move in picking.move_ids.filtered(lambda m: m.state not in ("done", "cancel")):
                move.quantity = move.product_uom_qty
                move.picked = True
        result = pickings.with_context(skip_backorder=True, cancel_backorder=True).button_validate()
        if isinstance(result, dict) and pickings.filtered(lambda p: p.state != "done"):
            raise UserError(self.env._("The receipt needs a decision in Odoo (%s).", result.get("name") or ""))
        return pickings.mapped("name")

    def algharb_create_bill(self, ref="", bill_date=""):
        """Creates the vendor bill of what can be billed on the order, with the supplier's invoice number
        and date (both on the deduction statement). Returns the bill ids."""
        self.ensure_one()
        if self.state != "purchase":
            raise UserError(self.env._("Only confirmed purchase orders can be billed."))
        if self.invoice_status != "to invoice":
            raise UserError(self.env._("There is nothing to bill on this order yet: receive the goods first."))
        before = self.invoice_ids
        self.action_create_invoice()
        bills = self.invoice_ids - before
        vals = {}
        if ref and ref.strip():
            vals["ref"] = ref.strip()[:64]
        if bill_date and DATE.match(bill_date):
            vals["invoice_date"] = bill_date
        if vals:
            bills.write(vals)
        return bills.ids


class PurchaseOrderLine(models.Model):
    _inherit = "purchase.order.line"

    def _prepare_account_move_line(self, move=False):
        values = super()._prepare_account_move_line(move)
        # Free-text lines: the description is the whole label, without the placeholder product name.
        frontend = self.env.ref("algharb_purchase_ma.product_purchase_line", raise_if_not_found=False)
        if self.display_type or not self.product_id:
            return values
        if self.product_id == frontend:
            values["name"] = self.name
        elif (self.name or "").strip() == self.product_id.name:
            # A product picked in the frontend keeps its bare name as the description: show it once,
            # with its reference, instead of "[REF] Name" followed by the same name again.
            values["name"] = self.product_id.display_name
        return values
