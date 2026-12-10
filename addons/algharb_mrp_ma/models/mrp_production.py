from odoo import api, fields, models
from odoo.exceptions import UserError

from .mrp_bom import _number

OPEN_STATES = ("confirmed", "progress", "to_close")


def _expiry(env, value):
    if not value:
        return False
    try:
        return fields.Datetime.to_datetime(fields.Date.to_date(value))
    except (TypeError, ValueError) as e:
        raise UserError(env._("The expiry date is not a valid date.")) from e


class MrpProduction(models.Model):
    _inherit = "mrp.production"

    def _algharb_check(self):
        self.env["mrp.bom"]._algharb_check_user()
        for production in self:
            if production.company_id != self.env.company:
                raise UserError(self.env._("This manufacturing order is not one of the company's."))

    def _algharb_check_open(self):
        self.ensure_one()
        if self.state not in OPEN_STATES:
            raise UserError(self.env._("This manufacturing order is done or cancelled."))

    def _algharb_status(self):
        """todo (waiting for components), ready (all in stock) or the order's own state."""
        self.ensure_one()
        if self.state not in OPEN_STATES:
            return self.state
        return "ready" if all(c["short"] <= 0 for c in self._algharb_components()) else "waiting"

    def _algharb_free_qty(self, product):
        """Quantity of a stocked product free to use in the components' location (all lots, expired excluded)."""
        self.ensure_one()
        if not product.is_storable:
            return None
        quants = self.env["stock.quant"].search([
            ("product_id", "=", product.id), ("location_id", "child_of", self.location_src_id.id)])
        now = fields.Datetime.now()
        return sum(q.quantity - q.reserved_quantity for q in quants
                   if not (q.lot_id.expiration_date and q.lot_id.expiration_date <= now))

    def _algharb_components(self):
        self.ensure_one()
        rows = []
        for move in self.move_raw_ids.filtered(lambda m: m.state != "cancel"):
            product = move.product_id
            needed = move.product_uom_qty
            done = move.state == "done"
            free = None if done else self._algharb_free_qty(product)
            if free is not None:
                # What this order already holds counts as available for it.
                free += sum(move.move_line_ids.mapped("quantity")) if not move.picked else 0.0
            rows.append({
                "move_id": move.id, "product": {"id": product.id, "name": product.name,
                                                "code": product.default_code or "", "tracking": product.tracking},
                "needed": needed, "uom": move.product_uom.name, "consumed": move.quantity if done else 0.0,
                "available": free, "short": max(needed - free, 0.0) if free is not None else 0.0,
                "lots": [{"name": l.lot_id.name, "qty": l.quantity,
                          "expiry": fields.Datetime.to_string(l.lot_id.expiration_date) if l.lot_id.expiration_date else False}
                         for l in move.move_line_ids if l.lot_id] if done else [],
                "available_lots": move._algharb_available_lots() if not done and product.tracking != "none" else [],
                "unit_cost": product.standard_price,
            })
        return rows

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "state": self.state, "status": self._algharb_status(),
            "product": {"id": self.product_id.id, "name": self.product_id.name,
                        "code": self.product_id.default_code or ""},
            "qty": self.product_qty, "produced": self.qty_produced if self.state == "done" else 0.0,
            "uom": self.product_uom_id.name, "warehouse": self.picking_type_id.warehouse_id.name or "",
            "date": fields.Datetime.to_string(self.date_finished or self.date_start) if (self.date_finished or self.date_start) else False,
            "lots": self.lot_producing_ids.mapped("name") if self.state == "done" else [],
            "origin": self.origin or "",
        }

    @api.model
    def _algharb_domain(self, status="todo", query=""):
        domain = [("company_id", "=", self.env.company.id)]
        if status == "todo":
            domain.append(("state", "in", OPEN_STATES))
        elif status == "done":
            domain.append(("state", "=", "done"))
        elif status == "cancel":
            domain.append(("state", "=", "cancel"))
        query = (query or "").strip()
        if query:
            domain += ["|", "|", ("name", "ilike", query), ("product_id.name", "ilike", query),
                       ("product_id.default_code", "ilike", query)]
        return domain

    @api.model
    def algharb_productions(self, status="todo", query="", offset=0, limit=20):
        """Manufacturing orders to do, done or cancelled, newest first."""
        self._algharb_check()
        domain = self._algharb_domain(status, query)
        orders = self.search(domain, offset=int(offset or 0), limit=min(int(limit or 20), 100), order="id desc")
        return {"rows": [o._algharb_row() for o in orders], "total": self.search_count(domain)}

    @api.model
    def algharb_production_create(self, bom_id, quantity, warehouse_id=False, extra_cost=0.0, origin=""):
        """A confirmed manufacturing order from a bill of materials, in a warehouse (the company's first by
        default), with an optional extra cost per unit made (labour, energy). Returns its id."""
        self._algharb_check()
        bom = self.env["mrp.bom"].browse(int(bom_id or 0)).exists()
        if not bom or not bom.active or bom.company_id not in (self.env.company, self.env["res.company"]):
            raise UserError(self.env._("Choose a bill of materials."))
        quantity = _number(self.env, quantity)
        Warehouse = self.env["stock.warehouse"]
        warehouse = Warehouse.browse(int(warehouse_id)).exists() if warehouse_id else \
            Warehouse.search([("company_id", "=", self.env.company.id)], order="sequence, id", limit=1)
        if not warehouse or warehouse.company_id != self.env.company:
            raise UserError(self.env._("Choose a warehouse."))
        if not warehouse.manu_type_id:
            raise UserError(self.env._("Warehouse %s has no manufacturing operation.", warehouse.name))
        if not warehouse.manu_type_id.active:
            warehouse.manu_type_id.sudo().active = True
        product = bom._algharb_product()
        production = self.create({
            "product_id": product.id, "bom_id": bom.id, "product_qty": quantity,
            "product_uom_id": bom.product_uom_id.id, "picking_type_id": warehouse.manu_type_id.id,
            "company_id": self.env.company.id, "origin": (origin or "").strip()[:64] or False,
            "extra_cost": _number(self.env, extra_cost, positive=False),
        })
        production.action_confirm()
        return production.id

    def algharb_production_detail(self):
        """The order: components to consume with the stock free to use, the product made and its cost."""
        self.ensure_one()
        self._algharb_check()
        currency = self.company_id.currency_id
        components = self._algharb_components()
        product = self.product_id
        finished = self.move_finished_ids.filtered(lambda m: m.product_id == product and m.state == "done")
        made = sum(finished.mapped("quantity"))
        estimated = sum(c["needed"] * c["unit_cost"] for c in components) + self.extra_cost * self.product_qty
        backorders = self.production_group_id.production_ids - self if self.production_group_id else self.browse()
        return {
            **self._algharb_row(),
            "bom": {"id": self.bom_id.id, "name": self.bom_id.code or self.bom_id.product_tmpl_id.name} if self.bom_id else False,
            "tracking": product.tracking, "use_expiry": bool(product.use_expiration_date),
            "components": components, "extra_cost": self.extra_cost,
            "estimated_cost": currency.round(estimated),
            "estimated_unit_cost": currency.round(estimated / self.product_qty) if self.product_qty else 0.0,
            "cost": currency.round(sum(finished.mapped("value"))) if finished else False,
            "unit_cost": currency.round(sum(finished.mapped("value")) / made) if made else False,
            "lot_details": [{"name": l.name, "expiry": fields.Datetime.to_string(l.expiration_date) if l.expiration_date else False}
                            for l in self.lot_producing_ids] if self.state == "done" else [],
            "related": [{"id": o.id, "name": o.name, "state": o.state} for o in backorders.sorted("id")],
            "can_produce": self.state in OPEN_STATES,
            "currency": currency.name,
        }

    def _algharb_finished_lots(self, quantity, lot_name, expiry):
        """The lot (or serial numbers) the product made enters stock with."""
        product = self.product_id
        Lot = self.env["stock.lot"]
        expiry = _expiry(self.env, expiry)
        if product.tracking == "serial":
            if quantity != int(quantity):
                raise UserError(self.env._("Serial-numbered products are made in whole units."))
            lots = Lot
            for _i in range(int(quantity)):
                lots |= Lot.create({**self._prepare_stock_lot_values(), "product_id": product.id,
                                    "company_id": self.company_id.id})
            if expiry and product.use_expiration_date:
                lots.write({"expiration_date": expiry})
            return lots
        name = (lot_name or "").strip()[:64]
        if name:
            lot = Lot.search([("name", "=", name), ("product_id", "=", product.id),
                              ("company_id", "in", [self.company_id.id, False])], limit=1)
            if lot and self.env["stock.quant"].search_count([("lot_id", "=", lot.id), ("quantity", ">", 0)]):
                raise UserError(self.env._("Lot %s is already in stock: enter a new lot number.", name))
            if not lot:
                lot = Lot.create({"name": name, "product_id": product.id, "company_id": self.company_id.id})
        else:
            lot = Lot.create({**self._prepare_stock_lot_values(), "product_id": product.id,
                              "company_id": self.company_id.id})
        if expiry and product.use_expiration_date:
            lot.expiration_date = expiry
        return lot

    def _algharb_component_lots(self, move, needed, chosen):
        """(lot, qty) pairs for a tracked component: the lots chosen, or first to expire first."""
        available = move._algharb_available_lots()
        by_id = {a["lot_id"]: a for a in available}
        Lot = self.env["stock.lot"]
        pairs = []
        if chosen:
            for entry in chosen:
                qty = _number(self.env, entry.get("qty"), positive=False)
                if not qty:
                    continue
                info = by_id.get(int(entry.get("lot_id") or 0))
                if not info:
                    raise UserError(self.env._("This lot is not in stock for %s.", move.product_id.display_name))
                if info["expired"]:
                    raise UserError(self.env._("Lot %s is expired: it cannot be used.", info["name"]))
                if qty > info["qty"] + 1e-6:
                    raise UserError(self.env._("Only %(qty)s of lot %(lot)s is in stock.", qty=info["qty"], lot=info["name"]))
                pairs.append((Lot.browse(info["lot_id"]), qty))
            total = sum(q for _l, q in pairs)
            if abs(total - needed) > 1e-6:
                raise UserError(self.env._("The lots of %(product)s add up to %(total)s instead of %(needed)s.",
                                           product=move.product_id.display_name, total=total, needed=needed))
            return pairs
        left = needed
        for info in available:
            if left <= 1e-6:
                break
            if info["expired"]:
                continue
            take = min(left, info["qty"])
            if move.product_id.tracking == "serial":
                take = min(take, 1.0)
            pairs.append((Lot.browse(info["lot_id"]), take))
            left -= take
        if left > 1e-6:
            raise UserError(self.env._("Not enough %(product)s in stock in lots that have not expired (%(qty)s missing).",
                                       product=move.product_id.display_name, qty=round(left, 4)))
        return pairs

    def algharb_production_produce(self, quantity, lot_name="", expiry="", lots=None, backorder=True):
        """Produces part or all of the order: the components are consumed from stock (tracked ones by the lots
        given, {move id: [{lot_id, qty}]}, or first to expire first) and the product enters stock with its lot.
        When less than ordered is made, the rest stays as a new order (backorder=True) or is dropped.
        Returns the order's detail."""
        self.ensure_one()
        self._algharb_check()
        self._algharb_check_open()
        quantity = _number(self.env, quantity)
        if quantity > self.product_qty + 1e-6:
            raise UserError(self.env._("At most %s can be made on this order.", self.product_qty))
        lots = {int(k): v for k, v in (lots or {}).items()}
        # Components short in stock are refused (no negative stock from production).
        ratio = quantity / self.product_qty
        moves = self.move_raw_ids.filtered(lambda m: m.state not in ("done", "cancel"))
        moves._do_unreserve()
        for move in moves:
            needed = move.product_uom.round(move.product_uom_qty * ratio)
            free = self._algharb_free_qty(move.product_id)
            if free is not None and needed > free + 1e-6:
                raise UserError(self.env._("Not enough %(product)s in stock (%(qty)s missing).",
                                           product=move.product_id.display_name, qty=round(needed - free, 4)))
        if self.product_id.tracking != "none":
            self.lot_producing_ids = [(6, 0, self._algharb_finished_lots(quantity, lot_name, expiry).ids)]
        self.qty_producing = quantity
        self._set_qty_producing()
        for move in moves:
            needed = move.product_uom.round(move.product_uom_qty * ratio)
            if move.product_id.tracking != "none":
                move._algharb_set_lot_lines(self._algharb_component_lots(move, needed, lots.get(move.id)))
            else:
                if abs(move.quantity - needed) > 1e-6:
                    move.quantity = needed
                move.picked = True
        ctx = {"skip_backorder": True, "skip_consumption": True, "skip_redirection": True}
        if quantity < self.product_qty - 1e-6 and backorder:
            ctx["mo_ids_to_backorder"] = self.ids
        self.with_context(**ctx).button_mark_done()
        return self.algharb_production_detail()

    def algharb_production_cancel(self):
        """Cancels an order not produced yet."""
        self.ensure_one()
        self._algharb_check()
        self._algharb_check_open()
        self.action_cancel()
        return self.algharb_production_detail()
