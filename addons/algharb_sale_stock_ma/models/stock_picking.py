from odoo import models
from odoo.exceptions import AccessError


class StockPicking(models.Model):
    _inherit = "stock.picking"

    def _algharb_returned_sale_moves(self):
        return self.move_ids.filtered(lambda m: m.state == "done" and m.sale_line_id and m.quantity)

    def _algharb_can_credit_note(self):
        moves = self._algharb_returned_sale_moves()
        if self.picking_type_code == "incoming" and moves:
            return any(m.sale_line_id.qty_invoiced > 0 for m in moves) and (
                self.env.user.has_group("sales_team.group_sale_salesman")
                or self.env.user.has_group("account.group_account_invoice"))
        return super()._algharb_can_credit_note()

    def _algharb_make_credit_note(self):
        moves = self._algharb_returned_sale_moves()
        if self.picking_type_code != "incoming" or not moves:
            return super()._algharb_make_credit_note()
        if not (self.env.user.has_group("sales_team.group_sale_salesman")
                or self.env.user.has_group("account.group_account_invoice")):
            raise AccessError(self.env._("Only salespeople and billing users can make a customer credit note."))
        order = moves.sale_line_id.order_id[:1]
        vals = order._prepare_invoice()
        vals.update({"move_type": "out_refund", "ref": self.env._("Return %s", self.name), "invoice_line_ids": []})
        for move in moves:
            line = move.sale_line_id
            qty = move.product_uom._compute_quantity(move.quantity, line.product_uom_id)
            line_vals = line._prepare_invoice_line(quantity=qty)
            if line.product_id.invoice_policy == "order":
                # Invoiced on the ordered quantity: a linked credit note would ask to invoice it again.
                line_vals.pop("sale_line_ids", None)
            vals["invoice_line_ids"].append((0, 0, line_vals))
        # Same as sales invoicing: salespeople create invoices without accounting rights.
        return self.env["account.move"].sudo().with_company(order.company_id).create(vals).sudo(False)
