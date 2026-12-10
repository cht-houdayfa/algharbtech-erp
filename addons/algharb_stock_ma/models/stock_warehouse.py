import re

from odoo import api, models
from odoo.exceptions import AccessError, UserError

CODE = re.compile(r"^[A-Za-z0-9]{1,5}$")


class StockWarehouse(models.Model):
    _inherit = "stock.warehouse"

    @api.model
    def _algharb_enable_warehouses(self):
        """Turns on storage locations and multiple warehouses for all users (the Inventory settings), once,
        and activates the internal transfer types those settings would."""
        user_group = self.env.ref("base.group_user").sudo()
        added = []
        for xmlid in ("stock.group_stock_multi_locations", "stock.group_stock_multi_warehouses"):
            group = self.env.ref(xmlid)
            if group not in user_group.implied_ids:
                added.append((4, group.id))
        if added:
            user_group.write({"implied_ids": added})
        self.sudo().search([("company_id", "=", self.env.company.id)]).int_type_id.filtered(
            lambda t: not t.active).write({"active": True})

    def _algharb_row(self):
        self.ensure_one()
        quants = self.env["stock.quant"].search([("location_id", "child_of", self.view_location_id.id),
                                                 ("location_id.usage", "=", "internal")])
        products = quants.filtered(lambda q: q.quantity > 0).product_id
        Picking = self.env["stock.picking"]
        open_states = ("draft", "waiting", "confirmed", "assigned")
        return {
            "id": self.id, "name": self.name, "code": self.code,
            "city": self.partner_id.city or "", "street": self.partner_id.street or "",
            "products": len(products),
            "value": sum(q.quantity * q.product_id.standard_price for q in quants if q.quantity > 0),
            "receipts": Picking.search_count([("picking_type_id", "=", self.in_type_id.id), ("state", "in", open_states)]),
            "deliveries": Picking.search_count([("picking_type_id", "=", self.out_type_id.id), ("state", "in", open_states)]),
            "transfers": Picking.search_count([("picking_type_id", "=", self.int_type_id.id), ("state", "in", open_states)]),
        }

    @api.model
    def algharb_warehouses(self):
        """Warehouses of the company with their stock (products, value) and open operations."""
        warehouses = self.search([("company_id", "=", self.env.company.id)], order="sequence, id")
        return {"rows": [w._algharb_row() for w in warehouses],
                "can_manage": self.env.user.has_group("stock.group_stock_manager")}

    @api.model
    def algharb_warehouse_create(self, vals):
        """Creates a warehouse (with Odoo's own locations and operation types). vals: name, code (up to 5
        letters or digits, used in operation numbers), optional street and city. Returns its id."""
        if not self.env.user.has_group("stock.group_stock_manager"):
            raise UserError(self.env._("Only inventory administrators can create a warehouse."))
        name = (vals.get("name") or "").strip()[:100]
        code = (vals.get("code") or "").strip().upper()
        if not name:
            raise UserError(self.env._("Enter the warehouse name."))
        if not CODE.match(code):
            raise UserError(self.env._("The short code has 1 to 5 letters or digits."))
        company = self.env.company
        if self.search_count([("company_id", "=", company.id), "|", ("name", "=ilike", name), ("code", "=ilike", code)]):
            raise UserError(self.env._("A warehouse with this name or code already exists."))
        street, city = (vals.get("street") or "").strip()[:128], (vals.get("city") or "").strip()[:64]
        partner = company.partner_id
        if street or city:
            partner = self.env["res.partner"].sudo().create({
                "name": name, "type": "other", "parent_id": company.partner_id.id,
                "street": street or False, "city": city or False, "country_id": company.country_id.id,
            })
        self._algharb_enable_warehouses()
        warehouse = self.create({"name": name, "code": code, "company_id": company.id, "partner_id": partner.id})
        warehouse.int_type_id.active = True
        return warehouse.id

    @api.model
    def algharb_stock_alerts(self, limit=5):
        """What needs attention in stock, for the dashboard: lots expired or past their alert date
        (still in stock), and products whose forecast is below their minimum quantity."""
        if not self.env.user.has_group("stock.group_stock_user"):
            raise AccessError(self.env._("Only inventory users can see stock alerts."))
        limit = min(max(int(limit or 5), 1), 20)
        lots = self.env["stock.lot"].algharb_lots("all", limit=200)
        alerts = {}
        for status in ("expired", "expiring"):
            rows = self.env["stock.lot"].algharb_lots(status, limit=200)["rows"]
            alerts[status] = {"count": lots["totals"][status], "items": [{
                "lot": r["name"], "product_id": r["product_id"], "product": r["product"],
                "qty": r["qty"], "uom": r["uom"], "expiry": r["expiry"],
            } for r in rows[:limit]]}
        low = self.env["stock.warehouse.orderpoint"].search([
            ("company_id", "=", self.env.company.id), ("product_min_qty", ">", 0), ("product_id.active", "=", True),
        ]).filtered(lambda p: p.qty_forecast < p.product_min_qty)
        alerts["low"] = {"count": len(low), "items": [{
            "product_id": p.product_id.id, "product": p.product_id.display_name, "warehouse": p.warehouse_id.name,
            "forecast": p.qty_forecast, "min": p.product_min_qty, "uom": p.product_uom.name,
        } for p in low.sorted(lambda p: p.qty_forecast - p.product_min_qty)[:limit]]}
        return alerts
