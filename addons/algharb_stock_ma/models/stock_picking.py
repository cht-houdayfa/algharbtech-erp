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
            "partner": self.partner_id.commercial_partner_id.name or False, "origin": self.origin or False,
            "scheduled": _dt(self.scheduled_date), "done_at": _dt(self.date_done),
            "backorder_of": self.backorder_id and {"id": self.backorder_id.id, "name": self.backorder_id.name} or False,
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
            "lines": [{
                "move_id": m.id, "product": m.product_id.display_name, "uom": m.product_uom.name,
                "ordered": m.product_uom_qty, "done": m.quantity if done else 0.0,
                "available": m.product_id.with_company(self.company_id).qty_available,
                "tracked": m.product_id.tracking != "none",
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
