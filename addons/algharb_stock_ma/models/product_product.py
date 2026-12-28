import base64

from odoo import _, api, fields, models
from odoo.exceptions import UserError
from odoo.fields import Domain

from .stock_picking import _expiry

STOCK_FILTERS = ("all", "low", "out")
MAX_IMAGE_BYTES = 2 * 1024 * 1024
IMAGE_SIZES = (256, 1024)


def _image_kind(raw):
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    return None


class ProductProduct(models.Model):
    _inherit = "product.product"

    def _algharb_warehouse(self):
        """The warehouse in the context (warehouse_id), else the company's main one."""
        Warehouse = self.env["stock.warehouse"]
        wanted = self.env.context.get("warehouse_id")
        if isinstance(wanted, int):
            warehouse = Warehouse.search([("id", "=", wanted), ("company_id", "=", self.env.company.id)], limit=1)
            if warehouse:
                return warehouse
        warehouse = Warehouse.search([("company_id", "=", self.env.company.id)], limit=1)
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
            "weighed": self._algharb_weighed(),
            "category": self.categ_id.display_name or "",
            "qty": qty,
            "forecast": self.virtual_available,
            "min_qty": min_qty,
            "price": self.lst_price,
            "cost": self.standard_price,
            "value": qty * self.standard_price if qty > 0 else 0.0,
            "status": self._algharb_status(qty, min_qty),
            "tracking": self.tracking,
            "use_expiry": bool(self.use_expiration_date),
            "expiry_days": self.expiration_time if self.use_expiration_date else 0,
            "alert_days": self.alert_time if self.use_expiration_date else 0,
        }

    @api.model
    def algharb_stock_list(self, stock_filter="all", query="", offset=0, limit=20, warehouse_id=False):
        """Tracked products with their stock, filtered (all / low / out) and searched; plus totals.
        With a warehouse, quantities and minimums are those of that warehouse."""
        if warehouse_id:
            warehouse = self.env["stock.warehouse"].search(
                [("id", "=", int(warehouse_id)), ("company_id", "=", self.env.company.id)], limit=1)
            if not warehouse:
                raise UserError(_("This warehouse is not one of the company's."))
            self = self.with_context(warehouse_id=warehouse.id)
        stock_filter = stock_filter if stock_filter in STOCK_FILTERS else "all"
        domain = Domain([("is_storable", "=", True), ("type", "=", "consu")])
        query = (query or "").strip()[:100]
        if query:
            domain &= Domain("name", "ilike", query) | Domain("default_code", "ilike", query) | Domain("barcode", "=", query)
        products = self.search(domain, order="default_code, name, id").with_context(self.env.context)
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
        total = len(rows)
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 200)
        rows = rows[offset:offset + limit]
        images = self.browse([r["id"] for r in rows])._algharb_image_versions()
        rows = [{**r, "image": images[r["id"]]} for r in rows]
        return {"rows": rows, "total": total, "totals": totals}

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
        location = self._algharb_warehouse().lot_stock_id
        by_lot = {}
        for quant in self.env["stock.quant"].search([("product_id", "=", self.id), ("lot_id", "!=", False),
                                                     ("location_id", "child_of", location.id)]):
            by_lot[quant.lot_id] = by_lot.get(quant.lot_id, 0.0) + quant.quantity
        now = fields.Datetime.now()
        lots = [{
            "id": lot.id, "name": lot.name, "qty": qty,
            "expiry": fields.Datetime.to_string(lot.expiration_date) if lot.expiration_date else False,
            "status": lot._algharb_status(now),
        } for lot, qty in sorted(by_lot.items(), key=lambda i: (not i[0].expiration_date, i[0].expiration_date or now, i[0].name))
            if qty > 0]
        warehouses = self.env["stock.warehouse"].search([("company_id", "=", self.env.company.id)], order="sequence, id")
        per_warehouse = [{
            "id": w.id, "name": w.name, "code": w.code,
            "qty": self.with_context(warehouse_id=w.id).qty_available,
            "forecast": self.with_context(warehouse_id=w.id).virtual_available,
        } for w in warehouses] if len(warehouses) > 1 else []
        return {**row, "image": self._algharb_image_versions()[self.id], "moves": moves, "lots": lots,
                "taxes": [t.amount for t in self.taxes_id if t.amount_type == "percent"], "warehouses": per_warehouse}

    def algharb_set_quantity(self, quantity, warehouse_id=False):
        """Sets the counted quantity in the main warehouse stock location: a standard inventory adjustment."""
        if warehouse_id:
            self = self.with_context(warehouse_id=int(warehouse_id))
        self.ensure_one()
        if not self.is_storable:
            raise UserError(_("Stock is not tracked for %s.", self.display_name))
        if self.tracking != "none":
            raise UserError(_("%s is counted lot by lot.", self.display_name))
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

    def algharb_set_lot_quantity(self, lot_name, quantity, expiry="", warehouse_id=False):
        """Sets the counted quantity of one lot or serial number in the main warehouse (an inventory
        adjustment by lot); a new lot is created with its expiry date."""
        if warehouse_id:
            self = self.with_context(warehouse_id=int(warehouse_id))
        self.ensure_one()
        if self.tracking == "none":
            raise UserError(_("%s is not tracked by lot or serial number.", self.display_name))
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(_("Only inventory users can adjust stock."))
        name = (lot_name or "").strip()[:64]
        if not name:
            raise UserError(_("Enter the lot or serial number of %s.", self.display_name))
        quantity = float(quantity)
        if quantity < 0:
            raise UserError(_("The counted quantity cannot be negative."))
        if self.tracking == "serial" and quantity > 1:
            raise UserError(_("Each serial number of %s counts for exactly one unit.", self.display_name))
        expiry = _expiry(self.env, expiry)
        company = self.env.company
        Lot = self.env["stock.lot"]
        lot = Lot.search([("name", "=", name), ("product_id", "=", self.id), ("company_id", "in", [company.id, False])], limit=1)
        if not lot:
            vals = {"name": name, "product_id": self.id, "company_id": company.id}
            if expiry and self.use_expiration_date:
                vals["expiration_date"] = expiry
            lot = Lot.create(vals)
        elif expiry and self.use_expiration_date:
            lot.expiration_date = expiry
        location = self._algharb_warehouse().lot_stock_id
        Quant = self.env["stock.quant"].with_context(inventory_mode=True)
        quant = Quant.search([("product_id", "=", self.id), ("location_id", "=", location.id), ("lot_id", "=", lot.id),
                              ("package_id", "=", False), ("owner_id", "=", False)], limit=1)
        if quant:
            quant.inventory_quantity = quantity
        else:
            quant = Quant.create({"product_id": self.id, "location_id": location.id, "lot_id": lot.id,
                                  "inventory_quantity": quantity})
        quant._apply_inventory()
        return lot.id

    def algharb_set_min_qty(self, min_qty, warehouse_id=False):
        """Sets (or removes, with 0) the minimum quantity of the main warehouse: a standard reordering rule."""
        if warehouse_id:
            self = self.with_context(warehouse_id=int(warehouse_id))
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

    def _algharb_image_versions(self):
        """{product_id: a number that changes with the picture, or False without one}, so browsers can keep pictures."""
        return {p.id: int(p.write_date.timestamp()) if p.image_128 else False for p in self.with_context(bin_size=True)}

    @api.model
    def _algharb_check_image(self, data):
        """The picture given as base64 (PNG or JPEG, 2 MB at most), ready to be stored."""
        try:
            raw = base64.b64decode(data, validate=True)
        except (TypeError, ValueError):
            raise UserError(_("The picture could not be read.")) from None
        if len(raw) > MAX_IMAGE_BYTES:
            raise UserError(_("The picture must be 2 MB at most."))
        if not _image_kind(raw):
            raise UserError(_("The picture must be a PNG or JPEG image."))
        return base64.b64encode(raw)

    def algharb_set_image(self, data=None):
        """Sets the product's picture; empty removes it."""
        self.ensure_one()
        self.image_1920 = self._algharb_check_image(data) if data else False
        return self._algharb_image_versions()[self.id]

    def algharb_image(self, size=256):
        """The product's picture as base64 with its type, at most `size` pixels wide and high; False without one."""
        self.ensure_one()
        data = self[f"image_{size if size in IMAGE_SIZES else 256}"]
        if not data:
            return False
        data = data.decode() if isinstance(data, bytes) else data
        return {"data": data, "type": _image_kind(base64.b64decode(data)) or "png"}

    @api.model
    def algharb_find_barcode(self, barcodes):
        """The product already saved under one of these barcodes (a UPC may be written with or without its leading 0)."""
        product = self.search([("barcode", "in", [str(b)[:64] for b in barcodes[:4]])], limit=1)
        return {"id": product.id, "name": product.name} if product else False

    def _algharb_weighed(self):
        """Sold in fractions (by weight, say), not by whole units."""
        self.ensure_one()
        kg = self.env.ref("uom.product_uom_kgm", raise_if_not_found=False)
        return bool(kg) and self.uom_id._has_common_reference(kg)

    @api.model
    def _algharb_product_values(self, vals):
        """Values other modules add to a product created or changed from the frontend (hook)."""
        return {}

    def algharb_update_product(self, vals):
        """Changes a product from its page: name, barcode, sale price and cost (and what other modules add)."""
        self.ensure_one()
        name = (vals.get("name") or "").strip()[:200]
        if not name:
            raise UserError(_("Enter the product name."))
        values = {"name": name, "barcode": (vals.get("barcode") or "").strip()[:64] or False}
        for field, key in (("list_price", "price"), ("standard_price", "cost")):
            if vals.get(key) is None:
                continue
            amount = float(vals[key])
            if amount < 0:
                raise UserError(_("Prices cannot be negative."))
            if amount != self[field]:
                values[field] = amount
        self.write({**values, **self._algharb_product_values(vals)})
        return True

    @api.model
    def _algharb_enable_lots(self):
        """Turns on lots and serial numbers for all users (the Inventory setting), once."""
        user_group = self.env.ref("base.group_user").sudo()
        # Lots, and lots with their expiry dates on delivery slips and invoices.
        xmlids = ("stock.group_production_lot", "stock.group_lot_on_delivery_slip",
                  "product_expiry.group_expiry_date_on_delivery_slip", "sale_stock.group_lot_on_invoice")
        groups = [self.env.ref(x, raise_if_not_found=False) for x in xmlids]
        added = [(4, g.id) for g in groups if g and g not in user_group.implied_ids]
        if added:
            user_group.write({"implied_ids": added})

    @api.model
    def algharb_create_stock_product(self, vals):
        """Creates a tracked product from the frontend form, with its opening quantity and minimum."""
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(_("Enter the product name."))
        tracking = vals.get("tracking") if vals.get("tracking") in ("lot", "serial") else "none"
        use_expiry = bool(vals.get("use_expiry")) and tracking != "none"
        if tracking != "none":
            self._algharb_enable_lots()
        unit = self.env.ref("uom.product_uom_kgm" if vals.get("uom") == "kg" else "uom.product_uom_unit")
        product = self.create({
            "name": name,
            "uom_id": unit.id,
            "type": "consu",
            "is_storable": True,
            "tracking": tracking,
            "use_expiration_date": use_expiry,
            **({"expiration_time": max(int(vals.get("expiry_days") or 0), 0),
                "alert_time": max(int(vals.get("alert_days") or 0), 0)} if use_expiry else {}),
            "default_code": (vals.get("code") or "").strip() or False,
            "barcode": (vals.get("barcode") or "").strip() or False,
            "list_price": float(vals.get("price") or 0),
            "standard_price": float(vals.get("cost") or 0),
            "taxes_id": [(6, 0, [vals["sale_tax_id"]])] if vals.get("sale_tax_id") else [(5, 0, 0)],
            "supplier_taxes_id": [(6, 0, [vals["purchase_tax_id"]])] if vals.get("purchase_tax_id") else [(5, 0, 0)],
            **({"image_1920": self._algharb_check_image(vals["image"])} if vals.get("image") else {}),
            **self._algharb_product_values(vals),
        })
        if float(vals.get("qty") or 0) > 0:
            if tracking == "none":
                product.algharb_set_quantity(vals["qty"])
            else:
                product.algharb_set_lot_quantity(vals.get("lot") or "", vals["qty"], vals.get("lot_expiry") or "")
        if float(vals.get("min_qty") or 0) > 0:
            product.algharb_set_min_qty(vals["min_qty"])
        return product.id
