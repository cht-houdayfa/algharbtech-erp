from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.fields import Domain

KINDS = ("incoming", "outgoing")
STATUSES = ("todo", "done", "all")
OPEN = ("draft", "waiting", "confirmed", "assigned")


def _dt(value):
    return fields.Datetime.to_string(value) if value else False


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
        }

    @api.model
    def algharb_operations(self, kind="incoming", status="todo", query="", offset=0, limit=20):
        """Receipts or deliveries of the company: to do (not validated), done, or all; searched by
        number, origin (order) or partner; plus how many of each kind are waiting."""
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
            raise UserError(self.env._("Only receipts and deliveries are handled here."))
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
                "returnable": self._algharb_returnable().get(m.id, 0.0),
            } for m in self.move_ids.filtered(lambda m: m.state != "cancel").sorted("id")],
        })
        return row

    def _algharb_check_open(self):
        self.ensure_one()
        if self.picking_type_code not in KINDS:
            raise UserError(self.env._("Only receipts and deliveries are handled here."))
        if self.state not in OPEN:
            raise UserError(self.env._("This operation is already validated or cancelled."))

    def algharb_picking_validate(self, quantities, backorder=True):
        """Validates the quantities really received or delivered, line by line.

        quantities: {move id: quantity}; a line left out or at 0 is not received/delivered now. What
        remains goes to a backorder (to receive or deliver later) or, without backorder, is dropped.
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
        if not any(wanted.values()):
            raise UserError(self.env._("Enter the quantity of at least one line."))
        if any(m.product_id.tracking != "none" and wanted.get(m.id) for m in moves):
            raise UserError(self.env._("Products tracked by lot or serial number are validated in Odoo."))
        if self.state == "draft":
            self.action_confirm()
        if self.picking_type_code == "outgoing":
            self.action_assign()
        for move in moves:
            qty = wanted.get(move.id, 0.0)
            # Deliveries may take stock below zero: the count on the inventory screen corrects it.
            move.quantity = qty
            move.picked = bool(qty)
        before = self.backorder_ids
        context = {"skip_backorder": True, "skip_sms": True}
        if not backorder:
            context["picking_ids_not_to_backorder"] = self.ids
        self.with_context(**context).button_validate()
        if self.state != "done":
            raise UserError(self.env._("The operation could not be validated: open it in Odoo."))
        created = self.backorder_ids - before
        return {"name": self.name, "backorder": created and {"id": created[0].id, "name": created[0].name} or False}

    def algharb_picking_cancel(self):
        """Cancels what is still expected on an operation (e.g. a backorder the supplier will not send)."""
        self._algharb_check_open()
        if not self.env.user.has_group("stock.group_stock_user"):
            raise UserError(self.env._("Only inventory users can cancel an operation."))
        self.action_cancel()
        return True

    # -- returns ---------------------------------------------------------------------------------------
    def _algharb_returnable(self):
        """{move id: quantity that can still be returned} of a done receipt or delivery."""
        self.ensure_one()
        if self.state != "done" or self.picking_type_code not in KINDS or self.return_id:
            return {}  # a return is not returned again here
        result = {}
        for move in self.move_ids.filtered(lambda m: m.state == "done" and m.location_dest_usage != "inventory"):
            returned = sum(m.quantity for m in move.returned_move_ids if m.state != "cancel")
            qty = move.product_uom.round(move.quantity - returned)
            if qty > 0:
                result[move.id] = qty
        return result

    def algharb_picking_return(self, quantities, reason=""):
        """Returns goods of a done receipt (to the supplier) or delivery (from the customer), now.

        quantities: {move id: quantity}, at most what was received or delivered and not returned yet.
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
        if not wanted:
            raise UserError(self.env._("Enter the quantity of at least one line."))
        if any(self.env["stock.move"].browse(m).product_id.tracking != "none" for m in wanted):
            raise UserError(self.env._("Products tracked by lot or serial number are validated in Odoo."))
        wizard = self.env["stock.return.picking"].with_context(active_id=self.id, active_model="stock.picking").create(
            {"picking_id": self.id})
        for line in wizard.product_return_moves:
            line.quantity = wanted.get(line.move_id.id, 0.0)
        returned = wizard._create_return()
        if reason and reason.strip():
            returned.message_post(body=self.env._("Reason for the return: %s", reason.strip()[:500]))
        returned.algharb_picking_validate({str(m.id): m.product_uom_qty for m in returned.move_ids}, backorder=False)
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
