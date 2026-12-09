from odoo import api, fields, models

LOT_FILTERS = ("all", "expiring", "expired")


def _dt(value):
    return fields.Datetime.to_string(value) if value else False


class StockLot(models.Model):
    _inherit = "stock.lot"

    def _algharb_status(self, now):
        self.ensure_one()
        if not self.expiration_date:
            return "none"
        if self.expiration_date <= now:
            return "expired"
        if self.alert_date and self.alert_date <= now:
            return "expiring"
        return "ok"

    @api.model
    def algharb_lots(self, lot_filter="all", query="", offset=0, limit=20):
        """Lots and serial numbers in stock (company's internal locations), first to expire first;
        filtered on expired / expiring (alert date reached) and searched by lot or product."""
        lot_filter = lot_filter if lot_filter in LOT_FILTERS else "all"
        domain = [("lot_id", "!=", False), ("quantity", ">", 0), ("location_id.usage", "=", "internal"),
                  ("company_id", "=", self.env.company.id)]
        query = (query or "").strip()[:100]
        if query:
            domain += ["|", "|", ("lot_id.name", "ilike", query), ("product_id.name", "ilike", query),
                       ("product_id.default_code", "ilike", query)]
        by_lot = {}
        for quant in self.env["stock.quant"].search(domain):
            by_lot[quant.lot_id] = by_lot.get(quant.lot_id, 0.0) + quant.quantity
        now = fields.Datetime.now()
        rows = [{
            "id": lot.id, "name": lot.name, "product_id": lot.product_id.id, "product": lot.product_id.display_name,
            "tracking": lot.product_id.tracking, "qty": qty, "uom": lot.product_id.uom_id.name,
            "expiry": _dt(lot.expiration_date), "alert": _dt(lot.alert_date), "status": lot._algharb_status(now),
        } for lot, qty in by_lot.items() if qty > 0]
        rows.sort(key=lambda r: (not r["expiry"], r["expiry"] or "", r["product"], r["name"]))
        totals = {
            "count": len(rows),
            "expired": sum(r["status"] == "expired" for r in rows),
            "expiring": sum(r["status"] == "expiring" for r in rows),
        }
        if lot_filter != "all":
            rows = [r for r in rows if r["status"] == lot_filter]
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 200)
        return {"rows": rows[offset:offset + limit], "total": len(rows), "totals": totals}
