from odoo import fields, models


class StockMove(models.Model):
    _inherit = "stock.move"

    def _algharb_lot_quants(self):
        self.ensure_one()
        return self.env["stock.quant"].search([
            ("product_id", "=", self.product_id.id), ("location_id", "child_of", self.location_id.id),
            ("lot_id", "!=", False), ("quantity", ">", 0)])

    def _algharb_available_lots(self):
        """Lots of the product in stock where this move takes from, first to expire first (FEFO)."""
        self.ensure_one()
        by_lot = {}
        for quant in self._algharb_lot_quants():
            by_lot[quant.lot_id] = by_lot.get(quant.lot_id, 0.0) + quant.quantity
        now = fields.Datetime.now()
        lots = sorted(by_lot, key=lambda lot: (
            not (lot.removal_date or lot.expiration_date), lot.removal_date or lot.expiration_date or now, lot.name))
        return [{
            "lot_id": lot.id, "name": lot.name, "qty": by_lot[lot],
            "expiry": fields.Datetime.to_string(lot.expiration_date) if lot.expiration_date else False,
            "expired": bool(lot.expiration_date and lot.expiration_date <= now),
        } for lot in lots]

    def _algharb_set_lot_lines(self, pairs):
        """Replaces the move's detailed lines by the given (lot, quantity) pairs, all picked."""
        self.ensure_one()
        self.move_line_ids.unlink()
        Line = self.env["stock.move.line"]
        base = {
            "move_id": self.id, "picking_id": self.picking_id.id, "product_id": self.product_id.id,
            "product_uom_id": self.product_uom.id, "location_dest_id": self.location_dest_id.id, "picked": True,
        }
        outgoing = self.location_id.usage == "internal"
        for lot, qty in pairs:
            if not outgoing:
                Line.create({**base, "lot_id": lot.id, "quantity": qty, "location_id": self.location_id.id})
                continue
            # Take the lot where it lies (sub-locations of the stock included).
            left = qty
            for quant in self._algharb_lot_quants().filtered(lambda q, lot=lot: q.lot_id == lot):
                take = min(left, quant.quantity)
                if take > 0:
                    Line.create({**base, "lot_id": lot.id, "quantity": take, "location_id": quant.location_id.id})
                    left -= take
            if left > 1e-6:
                Line.create({**base, "lot_id": lot.id, "quantity": left, "location_id": self.location_id.id})
        self.picked = bool(pairs)
