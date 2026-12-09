from odoo import models
from odoo.exceptions import AccessError


class StockPicking(models.Model):
    _inherit = "stock.picking"

    def _algharb_returned_purchase_moves(self):
        return self.move_ids.filtered(lambda m: m.state == "done" and m.purchase_line_id and m.quantity)

    def _algharb_purchase_credit_allowed(self):
        return (self.env.user.has_group("purchase.group_purchase_user")
                or self.env.user.has_group("account.group_account_invoice"))

    def _algharb_can_credit_note(self):
        moves = self._algharb_returned_purchase_moves()
        if self.picking_type_code == "outgoing" and moves:
            return any(m.purchase_line_id.qty_invoiced > 0 for m in moves) and self._algharb_purchase_credit_allowed()
        return super()._algharb_can_credit_note()

    def _algharb_make_credit_note(self):
        moves = self._algharb_returned_purchase_moves()
        if self.picking_type_code != "outgoing" or not moves:
            return super()._algharb_make_credit_note()
        if not self._algharb_purchase_credit_allowed():
            raise AccessError(self.env._("Only purchase and billing users can make a supplier credit note."))
        order = moves.purchase_line_id.order_id[:1]
        vals = order.with_context(default_move_type="in_refund")._prepare_invoice()
        vals.update({"ref": self.env._("Return %s", self.name), "invoice_line_ids": []})
        for move in moves:
            line = move.purchase_line_id
            line_vals = line._prepare_account_move_line()
            line_vals["quantity"] = move.product_uom._compute_quantity(move.quantity, line.product_uom_id)
            if line.product_id.purchase_method == "purchase":
                # Billed on the ordered quantity: a linked credit note would ask to bill it again.
                line_vals.pop("purchase_line_id", None)
            vals["invoice_line_ids"].append((0, 0, line_vals))
        return self.env["account.move"].sudo().with_company(order.company_id).create(vals).sudo(False)
