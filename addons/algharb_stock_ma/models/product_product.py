from odoo import _, api, fields, models
from odoo.exceptions import UserError
from odoo.fields import Domain

STOCK_FILTERS = ("all", "low", "out")


class ProductProduct(models.Model):
    _inherit = "product.product"

    def _algharb_warehouse(self):
        warehouse = self.env["stock.warehouse"].search([("company_id", "=", self.env.company.id)], limit=1)
        if not warehouse:
            raise UserError(_("No warehouse is configured for %s.", self.env.company.name))
        return warehouse

    def _algharb_min_qty(self):
        """{product_id: minimum quantity} from the reordering rules of the main warehouse."""
        if not self:
            return {}
        warehouse = self._algharb_warehouse()
        rules = self.env["stock.warehouse.orderpoint"].search([
            ("product_id", "in", self.ids), ("warehouse_id", "=", warehouse.id), ("trigger", "in", ("auto", "manual")),
        ])
        result = {}
        for rule in rules:
            result[rule.product_id.id] = max(result.get(rule.product_id.id, 0.0), rule.product_min_qty)
        return result

    def _algharb_status(self, qty, min_qty):
        rounding = self.uom_id.rounding
        if fields.Float.compare(qty, 0.0, precision_rounding=rounding) <= 0:
            return "out"
        if min_qty and fields.Float.compare(qty, min_qty, precision_rounding=rounding) <= 0:
            return "low"
        return "ok"

    def _algharb_row(self, min_qty):
        self.ensure_one()
        qty = self.qty_available
        return {
            "id": self.id,
            "name": self.name,
            "code": self.default_code or "",
            "barcode": self.barcode or "",
            "uom": self.uom_id.name,
            "category": self.categ_id.display_name or "",
            "qty": qty,
            "forecast": self.virtual_available,
            "min_qty": min_qty,
            "price": self.lst_price,
            "cost": self.standard_price,
            "value": qty * self.standard_price if qty > 0 else 0.0,
            "status": self._algharb_status(qty, min_qty),
        }

    @api.model
    def algharb_stock_list(self, stock_filter="all", query="", offset=0, limit=20):
        """Tracked products with their stock, filtered (all / low / out) and searched; plus totals."""
        stock_filter = stock_filter if stock_filter in STOCK_FILTERS else "all"
        domain = Domain([("is_storable", "=", True), ("type", "=", "consu")])
        query = (query or "").strip()[:100]
        if query:
            domain &= Domain("name", "ilike", query) | Domain("default_code", "ilike", query) | Domain("barcode", "=", query)
        products = self.search(domain, order="default_code, name, id")
        mins = products._algharb_min_qty()
        rows = [p._algharb_row(mins.get(p.id, 0.0)) for p in products]
        totals = {
            "count": len(rows),
            "value": sum(r["value"] for r in rows),
            "low": sum(r["status"] == "low" for r in rows),
            "out": sum(r["status"] == "out" for r in rows),
        }
        if stock_filter != "all":
            rows = [r for r in rows if r["status"] == stock_filter]
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 200)
        return {"rows": rows[offset:offset + limit], "total": len(rows), "totals": totals}

    def algharb_stock_detail(self, moves_limit=15):
        """One product: its stock row and its latest done stock moves."""
        self.ensure_one()
        row = self._algharb_row(self._algharb_min_qty().get(self.id, 0.0))
        lines = self.env["stock.move.line"].search(
            [("product_id", "=", self.id), ("state", "=", "done")], order="date desc, id desc", limit=moves_limit)
        moves = []
        for line in lines:
            incoming = line.location_dest_id.usage == "internal" and line.location_id.usage != "internal"
            outgoing = line.location_id.usage == "internal" and line.location_dest_id.usage != "internal"
            moves.append({
                "date": fields.Datetime.to_string(line.date),
                "reference": line.reference or line.move_id.reference or "",
                "kind": "inventory" if line.move_id.is_inventory else ("in" if incoming else "out" if outgoing else "internal"),
                "qty": line.quantity if incoming else -line.quantity if outgoing else line.quantity,
                "from": line.location_id.display_name, "to": line.location_dest_id.display_name,
            })
        return {**row, "taxes": [t.amount for t in self.taxes_id if t.amount_type == "percent"], "moves": moves}

    def algharb_set_quantity(self, quantity):
        """Sets the counted quantity in the main warehouse stock location: a standard inventory adjustment."""
        self.ensure_one()
        if not self.is_storable:
            raise UserError(_("Stock is not tracked for %s.", self.display_name))
        quantity = float(quantity)
        if quantity < 0:
            raise UserError(_("The counted quantity cannot be negative."))
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(_("Only inventory users can adjust stock."))
        location = self._algharb_warehouse().lot_stock_id
        quant = self.env["stock.quant"].with_context(inventory_mode=True).search(
            [("product_id", "=", self.id), ("location_id", "=", location.id), ("lot_id", "=", False),
             ("package_id", "=", False), ("owner_id", "=", False)], limit=1)
        if quant:
            quant.inventory_quantity = quantity
        else:
            quant = self.env["stock.quant"].with_context(inventory_mode=True).create({
                "product_id": self.id, "location_id": location.id, "inventory_quantity": quantity,
            })
        quant._apply_inventory()
        return self.qty_available

    def algharb_set_min_qty(self, min_qty):
        """Sets (or removes, with 0) the minimum quantity of the main warehouse: a standard reordering rule."""
        self.ensure_one()
        min_qty = max(float(min_qty or 0), 0.0)
        warehouse = self._algharb_warehouse()
        Rule = self.env["stock.warehouse.orderpoint"]
        rule = Rule.search([("product_id", "=", self.id), ("warehouse_id", "=", warehouse.id)], limit=1)
        if not min_qty:
            rule.unlink()
            return True
        if rule:
            rule.write({"product_min_qty": min_qty, "product_max_qty": max(rule.product_max_qty, min_qty)})
        else:
            Rule.create({
                "product_id": self.id, "warehouse_id": warehouse.id, "location_id": warehouse.lot_stock_id.id,
                "product_min_qty": min_qty, "product_max_qty": min_qty, "trigger": "manual",
            })
        return True

    @api.model
    def algharb_create_stock_product(self, vals):
        """Creates a tracked product from the frontend form, with its opening quantity and minimum."""
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(_("Enter the product name."))
        product = self.create({
            "name": name,
            "type": "consu",
            "is_storable": True,
            "default_code": (vals.get("code") or "").strip() or False,
            "barcode": (vals.get("barcode") or "").strip() or False,
            "list_price": float(vals.get("price") or 0),
            "standard_price": float(vals.get("cost") or 0),
            "taxes_id": [(6, 0, [vals["sale_tax_id"]])] if vals.get("sale_tax_id") else [(5, 0, 0)],
            "supplier_taxes_id": [(6, 0, [vals["purchase_tax_id"]])] if vals.get("purchase_tax_id") else [(5, 0, 0)],
        })
        if float(vals.get("qty") or 0) > 0:
            product.algharb_set_quantity(vals["qty"])
        if float(vals.get("min_qty") or 0) > 0:
            product.algharb_set_min_qty(vals["min_qty"])
        return product.id
