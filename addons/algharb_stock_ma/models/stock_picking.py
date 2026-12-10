import datetime
import re

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.fields import Domain

DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

KINDS = ("incoming", "outgoing", "internal")
PARTNER_KINDS = ("incoming", "outgoing")  # internal transfers have no partner, return or credit note
STATUSES = ("todo", "done", "all")
OPEN = ("draft", "waiting", "confirmed", "assigned")


def _dt(value):
    return fields.Datetime.to_string(value) if value else False


def _expiry(env, value):
    """A typed expiry date (YYYY-MM-DD) as the lot's datetime, at noon so no time zone moves the day."""
    value = (value or "").strip()
    if not value:
        return False
    try:
        if not DATE.match(value):
            raise ValueError(value)
        return datetime.datetime.combine(fields.Date.to_date(value), datetime.time(12, 0))
    except ValueError as e:
        raise UserError(env._("Enter expiry dates as YYYY-MM-DD.")) from e


class StockPicking(models.Model):
    _inherit = "stock.picking"

    algharb_credit_note_id = fields.Many2one(
        "account.move", string="Credit note of the return", copy=False, readonly=True, index="btree_not_null",
        help="Customer or supplier credit note made from this return in the web frontend.")

    # -- lists -----------------------------------------------------------------------------------------
    @api.model
    def _algharb_domain(self, kind, status, query):
        domain = Domain([("picking_type_code", "=", kind), ("company_id", "=", self.env.company.id)])
        if status == "todo":
            domain &= Domain("state", "in", OPEN)
        elif status == "done":
            domain &= Domain("state", "=", "done")
        else:
            domain &= Domain("state", "!=", "cancel")
        query = (query or "").strip()
        if query:
            domain &= (Domain("name", "ilike", query) | Domain("origin", "ilike", query)
                       | Domain("partner_id", "ilike", query))
        return domain

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "kind": self.picking_type_code, "state": self.state,
            "partner": self.partner_id.commercial_partner_id.name or False,
            # A return's own origin only says "Return of ..."; show the order instead.
            "origin": (self.return_id.origin if self.return_id else self.origin) or False,
            "scheduled": _dt(self.scheduled_date), "done_at": _dt(self.date_done),
            "backorder_of": self.backorder_id and {"id": self.backorder_id.id, "name": self.backorder_id.name} or False,
            "return_of": self.return_id and {"id": self.return_id.id, "name": self.return_id.name} or False,
            "line_count": len(self.move_ids.filtered(lambda m: m.state != "cancel")),
            "warehouse": self.picking_type_id.warehouse_id.name or False,
            "to_warehouse": self.location_dest_id.warehouse_id.name or False,
        }

    @api.model
    def algharb_operations(self, kind="incoming", status="todo", query="", offset=0, limit=20):
        """Receipts, deliveries or transfers between warehouses of the company: to do (not validated),
        done, or all; searched by number, origin (order) or partner; plus how many of each are waiting."""
        kind = kind if kind in KINDS else "incoming"
        status = status if status in STATUSES else "todo"
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 100)
        domain = self._algharb_domain(kind, status, query)
        order = "scheduled_date asc, id asc" if status == "todo" else "date_done desc, id desc"
        pickings = self.search(domain, offset=offset, limit=limit, order=order)
        return {
            "rows": [p._algharb_row() for p in pickings],
            "total": self.search_count(domain),
            "waiting": {k: self.search_count(self._algharb_domain(k, "todo", "")) for k in KINDS},
        }

    # -- one operation ---------------------------------------------------------------------------------
    def algharb_picking_detail(self):
        self.ensure_one()
        if self.picking_type_code not in KINDS:
            raise UserError(self.env._("Only receipts, deliveries and transfers are handled here."))
        done = self.state == "done"
        row = self._algharb_row()
        row.update({
            "can_validate": self.state in OPEN and self.env.user.has_group("stock.group_stock_user"),
            "backorders": [{"id": b.id, "name": b.name, "state": b.state} for b in self.backorder_ids],
            "returns": [{"id": r.id, "name": r.name, "state": r.state} for r in self.return_ids],
            "credit_note": self.algharb_credit_note_id and {
                "id": self.algharb_credit_note_id.id, "name": self.algharb_credit_note_id.name,
                "move_type": self.algharb_credit_note_id.move_type,
            } or False,
            "can_credit_note": done and bool(self.return_id) and not self.algharb_credit_note_id
            and self._algharb_can_credit_note(),
            "can_return": done and bool(self._algharb_returnable()) and self.env.user.has_group("stock.group_stock_user"),
            "lines": [{
                "move_id": m.id, "product": m.product_id.display_name, "uom": m.product_uom.name,
                "ordered": m.product_uom_qty, "done": m.quantity if done else 0.0,
                "available": m.product_id.with_company(self.company_id).qty_available,
                "tracked": m.product_id.tracking != "none",
                "tracking": m.product_id.tracking,
                "use_expiry": bool(m.product_id.use_expiration_date),
                "lots": [{"lot_id": ml.lot_id.id, "name": ml.lot_id.name or ml.lot_name, "qty": ml.quantity,
                          "expiry": _dt(ml.lot_id.expiration_date)}
                         for ml in m.move_line_ids if done and (ml.lot_id or ml.lot_name)],
                "available_lots": m._algharb_available_lots() if not done and self.picking_type_code in ("outgoing", "internal")
                and m.product_id.tracking != "none" else [],
                "returnable": self._algharb_returnable().get(m.id, 0.0),
                "returnable_lots": [
                    {"lot_id": lot.id, "name": lot.name, "qty": qty, "expiry": _dt(lot.expiration_date)}
                    for lot, qty in self._algharb_returnable_lots().get(m.id, {}).items()],
            } for m in self.move_ids.filtered(lambda m: m.state != "cancel").sorted("id")],
        })
        return row

    def _algharb_check_open(self):
        self.ensure_one()
        if self.picking_type_code not in KINDS:
            raise UserError(self.env._("Only receipts, deliveries and transfers are handled here."))
        if self.state not in OPEN:
            raise UserError(self.env._("This operation is already validated or cancelled."))

    def algharb_picking_validate(self, quantities, backorder=True, lots=None):
        """Validates the quantities really received or delivered, line by line.

        quantities: {move id: quantity}; a line left out or at 0 is not received/delivered now. What
        remains goes to a backorder (to receive or deliver later) or, without backorder, is dropped.
        lots: {move id: [{"name" or "lot_id", "qty", "expiry"}]} for products tracked by lot or serial
        number; their quantity is the sum of their lots. Receipts name the lots (new or existing, with
        the expiry date); deliveries pick existing lots in stock, never expired ones.
        Returns the operation's name and its backorder, if any.
        """
        self._algharb_check_open()
        moves = self.move_ids.filtered(lambda m: m.state not in ("done", "cancel"))
        wanted = {}
        for key, value in (quantities or {}).items():
            try:
                move_id, qty = int(key), float(value)
            except (TypeError, ValueError) as e:
                raise UserError(self.env._("Quantities must be positive numbers.")) from e
            if qty < 0:
                raise UserError(self.env._("Quantities must be positive numbers."))
            if move_id not in moves.ids:
                raise UserError(self.env._("This line is not part of the operation."))
            wanted[move_id] = qty
        lot_lines = self._algharb_read_lots(moves, lots or {})
        for move in moves.filtered(lambda m: m.product_id.tracking != "none"):
            wanted[move.id] = sum(qty for _lot, qty in lot_lines.get(move.id, []))
        if not any(wanted.values()):
            raise UserError(self.env._("Enter the quantity of at least one line."))
        if self.state == "draft":
            self.action_confirm()
        if self.picking_type_code in ("outgoing", "internal"):
            self.action_assign()
        for move in moves:
            qty = wanted.get(move.id, 0.0)
            if move.id in lot_lines:
                move._algharb_set_lot_lines(lot_lines[move.id])
                continue
            # Deliveries may take stock below zero: the count on the inventory screen corrects it.
            move.quantity = qty
            move.picked = bool(qty)
        before = self.backorder_ids
        # Expired lots are refused above on deliveries; returns to the supplier may send them back.
        context = {"skip_backorder": True, "skip_sms": True, "skip_expired": True}
        if not backorder:
            context["picking_ids_not_to_backorder"] = self.ids
        self.with_context(**context).button_validate()
        if self.state != "done":
            raise UserError(self.env._("The operation could not be validated: open it in Odoo."))
        created = self.backorder_ids - before
        return {"name": self.name, "backorder": created and {"id": created[0].id, "name": created[0].name} or False}

    def _algharb_read_lots(self, moves, lots):
        """Checks the lots typed for the tracked lines; returns {move id: [(stock.lot, qty)]}."""
        Lot = self.env["stock.lot"]
        result = {}
        incoming = self.picking_type_code == "incoming"
        for key, entries in lots.items():
            try:
                move = moves.filtered(lambda m, k=int(key): m.id == k)
            except (TypeError, ValueError) as e:
                raise UserError(self.env._("This line is not part of the operation.")) from e
            if not move:
                raise UserError(self.env._("This line is not part of the operation."))
            product = move.product_id
            if product.tracking == "none":
                raise UserError(self.env._("%s is not tracked by lot or serial number.", product.display_name))
            pairs, seen = [], set()
            for entry in entries or []:
                try:
                    qty = float(entry.get("qty") or 0)
                except (TypeError, ValueError) as e:
                    raise UserError(self.env._("Quantities must be positive numbers.")) from e
                if qty < 0:
                    raise UserError(self.env._("Quantities must be positive numbers."))
                if not qty:
                    continue
                if product.tracking == "serial" and qty != 1:
                    raise UserError(self.env._("Each serial number of %s counts for exactly one unit.", product.display_name))
                if entry.get("lot_id"):
                    lot = Lot.browse(int(entry["lot_id"])).exists()
                    if not lot or lot.product_id != product:
                        raise UserError(self.env._("This lot is not a lot of %s.", product.display_name))
                elif incoming:
                    name = (entry.get("name") or "").strip()[:64]
                    if not name:
                        raise UserError(self.env._("Enter the lot or serial number of %s.", product.display_name))
                    expiry = _expiry(self.env, entry.get("expiry"))
                    lot = Lot.search([("name", "=", name), ("product_id", "=", product.id),
                                      ("company_id", "in", [self.company_id.id, False])], limit=1)
                    if not lot:
                        vals = {"name": name, "product_id": product.id, "company_id": self.company_id.id}
                        if expiry and product.use_expiration_date:
                            vals["expiration_date"] = expiry
                        lot = Lot.create(vals)
                    elif expiry and product.use_expiration_date and not lot.expiration_date:
                        lot.expiration_date = expiry
                else:
                    raise UserError(self.env._("Choose the lots of %s from the stock.", product.display_name))
                if lot.id in seen:
                    raise UserError(self.env._("Lot %s is entered twice.", lot.name))
                seen.add(lot.id)
                if not incoming and not self.return_id:
                    if self.picking_type_code == "outgoing" and lot.expiration_date and lot.expiration_date <= fields.Datetime.now():
                        raise UserError(self.env._("Lot %(lot)s of %(product)s is expired: it cannot be delivered.",
                                                   lot=lot.name, product=product.display_name))
                    available = sum(q["qty"] for q in move._algharb_available_lots() if q["lot_id"] == lot.id)
                    if qty > available + 1e-6:
                        raise UserError(self.env._("Only %(qty)s of lot %(lot)s is in stock.", qty=available, lot=lot.name))
                pairs.append((lot, qty))
            result[move.id] = pairs
        return result

    def algharb_picking_cancel(self):
        """Cancels what is still expected on an operation (e.g. a backorder the supplier will not send)."""
        self._algharb_check_open()
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(self.env._("Only inventory users can cancel an operation."))
        self.action_cancel()
        return True

    # -- transfers between warehouses -------------------------------------------------------------------
    @api.model
    def algharb_transfer_create(self, from_warehouse_id, to_warehouse_id, lines, note=""):
        """Creates a transfer of goods from one warehouse's stock to another's (Odoo's internal transfer
        of the sending warehouse), ready to validate. lines: [{"product_id", "qty"}]. Returns its id."""
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(self.env._("Only inventory users can move stock."))
        Warehouse = self.env["stock.warehouse"]
        source = Warehouse.browse(int(from_warehouse_id or 0)).exists()
        dest = Warehouse.browse(int(to_warehouse_id or 0)).exists()
        company = self.env.company
        if not source or not dest or source.company_id != company or dest.company_id != company:
            raise UserError(self.env._("Choose two warehouses of the company."))
        if source == dest:
            raise UserError(self.env._("Choose two different warehouses."))
        moves, seen = [], set()
        for line in lines or []:
            try:
                product_id, qty = int(line.get("product_id") or 0), float(line.get("qty") or 0)
            except (TypeError, ValueError, AttributeError) as e:
                raise UserError(self.env._("Quantities must be positive numbers.")) from e
            if qty < 0:
                raise UserError(self.env._("Quantities must be positive numbers."))
            if not qty:
                continue
            product = self.env["product.product"].browse(product_id).exists()
            if not product or not product.is_storable:
                raise UserError(self.env._("Choose products whose stock is tracked."))
            if product.id in seen:
                raise UserError(self.env._("%s is entered twice.", product.display_name))
            seen.add(product.id)
            moves.append((0, 0, {
                "product_id": product.id, "product_uom_qty": qty, "product_uom": product.uom_id.id,
                "location_id": source.lot_stock_id.id, "location_dest_id": dest.lot_stock_id.id,
            }))
        if not moves:
            raise UserError(self.env._("Enter the quantity of at least one line."))
        self.env["stock.warehouse"]._algharb_enable_warehouses()
        ptype = source.int_type_id.with_context(active_test=False)
        picking = self.create({
            "picking_type_id": ptype.id, "location_id": source.lot_stock_id.id,
            "location_dest_id": dest.lot_stock_id.id, "origin": (note or "").strip()[:100] or False,
            "move_ids": moves,
        })
        picking.action_confirm()
        picking.action_assign()
        return picking.id

    # -- returns ---------------------------------------------------------------------------------------
    def _algharb_returnable(self):
        """{move id: quantity that can still be returned} of a done receipt or delivery."""
        self.ensure_one()
        if self.state != "done" or self.picking_type_code not in PARTNER_KINDS or self.return_id:
            return {}  # a return is not returned again here
        result = {}
        for move in self.move_ids.filtered(lambda m: m.state == "done" and m.location_dest_usage != "inventory"):
            returned = sum(m.quantity for m in move.returned_move_ids if m.state != "cancel")
            qty = move.product_uom.round(move.quantity - returned)
            if qty > 0:
                result[move.id] = qty
        return result

    def _algharb_returnable_lots(self):
        """{move id: {stock.lot: quantity that can still be returned}} of the tracked lines."""
        self.ensure_one()
        result = {}
        for move_id in self._algharb_returnable():
            move = self.env["stock.move"].browse(move_id)
            if move.product_id.tracking == "none":
                continue
            per_lot = {}
            for line in move.move_line_ids.filtered("lot_id"):
                per_lot[line.lot_id] = per_lot.get(line.lot_id, 0.0) + line.quantity
            for line in move.returned_move_ids.filtered(lambda m: m.state != "cancel").move_line_ids.filtered("lot_id"):
                per_lot[line.lot_id] = per_lot.get(line.lot_id, 0.0) - line.quantity
            result[move_id] = {lot: qty for lot, qty in sorted(per_lot.items(), key=lambda i: i[0].name) if qty > 1e-6}
        return result

    def algharb_picking_return(self, quantities, reason="", lots=None):
        """Returns goods of a done receipt (to the supplier) or delivery (from the customer), now.

        quantities: {move id: quantity}, at most what was received or delivered and not returned yet.
        lots: {move id: {lot id: quantity}} for products tracked by lot or serial number (their quantity
        is the sum of their lots), each at most what is left of that lot on the line.
        The return is validated at once and updates the order (to refund), so a credit note can follow.
        Returns the return operation's id and name.
        """
        self.ensure_one()
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(self.env._("Only inventory users can record a return."))
        returnable = self._algharb_returnable()
        if not returnable:
            raise UserError(self.env._("Nothing left to return on this operation."))
        wanted = {}
        for key, value in (quantities or {}).items():
            try:
                move_id, qty = int(key), float(value)
            except (TypeError, ValueError) as e:
                raise UserError(self.env._("Quantities must be positive numbers.")) from e
            if qty < 0:
                raise UserError(self.env._("Quantities must be positive numbers."))
            if move_id not in returnable:
                raise UserError(self.env._("This line is not part of the operation."))
            if qty > returnable[move_id] + 1e-6:
                raise UserError(self.env._("You cannot return more than was received or delivered."))
            if qty:
                wanted[move_id] = qty
        returnable_lots = self._algharb_returnable_lots()
        wanted_lots = {}
        for key, per_lot in (lots or {}).items():
            try:
                move_id = int(key)
                per_lot = {int(lot): float(qty) for lot, qty in (per_lot or {}).items()}
            except (TypeError, ValueError, AttributeError) as e:
                raise UserError(self.env._("Quantities must be positive numbers.")) from e
            if move_id not in returnable_lots:
                raise UserError(self.env._("This line is not part of the operation."))
            left = {lot.id: qty for lot, qty in returnable_lots[move_id].items()}
            for lot_id, qty in per_lot.items():
                if qty < 0:
                    raise UserError(self.env._("Quantities must be positive numbers."))
                if qty and lot_id not in left:
                    raise UserError(self.env._("This lot is not part of the line."))
                if qty > left.get(lot_id, 0.0) + 1e-6:
                    raise UserError(self.env._("You cannot return more than was received or delivered."))
            wanted_lots[move_id] = {lot_id: qty for lot_id, qty in per_lot.items() if qty}
            wanted.pop(move_id, None)
            if wanted_lots[move_id]:
                wanted[move_id] = sum(wanted_lots[move_id].values())
        for move_id in list(wanted):
            if move_id in returnable_lots and move_id not in wanted_lots:
                raise UserError(self.env._("Choose the lots or serial numbers to return."))
        if not wanted:
            raise UserError(self.env._("Enter the quantity of at least one line."))
        wizard = self.env["stock.return.picking"].with_context(active_id=self.id, active_model="stock.picking").create(
            {"picking_id": self.id})
        for line in wizard.product_return_moves:
            line.quantity = wanted.get(line.move_id.id, 0.0)
        returned = wizard._create_return()
        if reason and reason.strip():
            returned.message_post(body=self.env._("Reason for the return: %s", reason.strip()[:500]))
        returned_lots = {
            str(m.id): [{"lot_id": lot_id, "qty": qty} for lot_id, qty in wanted_lots[m.origin_returned_move_id.id].items()]
            for m in returned.move_ids if m.origin_returned_move_id.id in wanted_lots}
        returned.algharb_picking_validate({str(m.id): m.product_uom_qty for m in returned.move_ids}, backorder=False,
                                          lots=returned_lots)
        return {"id": returned.id, "name": returned.name}

    # -- credit note of a return (sales and purchases bridges) ---------------------------------------
    def _algharb_can_credit_note(self):
        """Whether a credit note can be made from this done return; the sales and purchases bridges say."""
        return False

    def _algharb_make_credit_note(self):
        raise UserError(self.env._("No order is linked to this return."))

    def algharb_return_credit_note(self):
        """Draft credit note of the goods returned, at the order's prices and taxes; returns its id."""
        self.ensure_one()
        if self.state != "done" or not self.return_id:
            raise UserError(self.env._("A credit note is made from a validated return."))
        if self.algharb_credit_note_id:
            raise UserError(self.env._("The credit note of this return already exists."))
        if not self._algharb_can_credit_note():
            raise UserError(self.env._("Nothing invoiced on the order for these products: no credit note is needed."))
        move = self._algharb_make_credit_note()
        self.sudo().algharb_credit_note_id = move
        return move.id
