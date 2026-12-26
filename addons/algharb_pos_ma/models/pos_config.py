from datetime import datetime, time, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError


def _dt(value):
    return fields.Datetime.to_string(value) if value else False


class PosConfig(models.Model):
    _inherit = "pos.config"

    def _algharb_check_user(self):
        if not self.env.user.has_group("point_of_sale.group_pos_user"):
            raise AccessError(self.env._("Only point of sale users can use the till."))

    def _algharb_methods(self):
        """Cash first, then card, then the customer account when the till sells on credit."""
        self.ensure_one()
        order = {"cash": 0, "bank": 1, "pay_later": 2}
        return self.payment_method_ids.filtered(lambda m: m.type in order).sorted(
            lambda m: (order[m.type], m.sequence, m.id))

    def algharb_pos_set_credit(self, enabled):
        """Turns selling on credit (the customer's account, the grocer's notebook) on or off for this till."""
        self.ensure_one()
        if not self.env.user.has_group("point_of_sale.group_pos_manager"):
            raise AccessError(self.env._("Only point of sale administrators can change a till."))
        if self.company_id != self.env.company:
            raise UserError(self.env._("This till is not one of the company's."))
        if self.current_session_id:
            raise UserError(self.env._("Close the till first: its payment methods cannot change while it is open."))
        current = self.payment_method_ids.filtered(lambda m: m.type == "pay_later")
        if enabled and not current:
            Method = self.env["pos.payment.method"]
            # Only a method that names the customer: the debt must be theirs in accounting too.
            method = Method.search([("company_id", "=", self.company_id.id), ("journal_id", "=", False),
                                    ("split_transactions", "=", True)], limit=1)
            method = method or Method.create({"name": self.env._("Customer account"), "company_id": self.company_id.id,
                                              "split_transactions": True, "sequence": 2})
            self.payment_method_ids = [(4, method.id)]
        elif not enabled and current:
            self.payment_method_ids = [(3, m.id) for m in current]
        return True

    def _algharb_row(self):
        self.ensure_one()
        session = self.current_session_id
        return {
            "id": self.id,
            "name": self.name,
            "warehouse": self.picking_type_id.warehouse_id.name or "",
            "session": session._algharb_summary() if session else False,
            "methods": [{"id": m.id, "name": m.name, "type": m.type} for m in self._algharb_methods()],
            "credit": any(m.type == "pay_later" for m in self._algharb_methods()),
        }

    @api.model
    def algharb_pos_overview(self):
        """The company's tills with their open session, and the latest closed sessions."""
        self._algharb_check_user()
        configs = self.search([("company_id", "=", self.env.company.id)], order="name, id")
        closed = self.env["pos.session"].search(
            [("config_id", "in", configs.ids), ("state", "=", "closed")], order="stop_at desc, id desc", limit=10)
        return {
            "registers": [c._algharb_row() for c in configs],
            "closed": [s._algharb_summary() for s in closed],
            "can_manage": self.env.user.has_group("point_of_sale.group_pos_manager"),
        }

    @api.model
    def algharb_pos_create(self, name, warehouse_id=False):
        """A new till selling from a warehouse, with its own cash journal and the company's card method."""
        if not self.env.user.has_group("point_of_sale.group_pos_manager"):
            raise AccessError(self.env._("Only point of sale administrators can create a till."))
        name = (name or "").strip()[:64]
        if not name:
            raise UserError(self.env._("Enter the name of the till."))
        company = self.env.company
        if self.search_count([("company_id", "=", company.id), ("name", "=ilike", name)]):
            raise UserError(self.env._("A till with this name already exists."))
        warehouse = self.env["stock.warehouse"].browse(int(warehouse_id or 0)).exists() if warehouse_id else \
            self.env["stock.warehouse"].search([("company_id", "=", company.id)], limit=1)
        if not warehouse or warehouse.company_id != company:
            raise UserError(self.env._("Choose a warehouse of the company."))
        journal, method_ids = self._create_journal_and_payment_methods(
            cash_journal_vals={"name": self.env._("Cash %s", name), "show_on_dashboard": False})
        methods = self.env["pos.payment.method"].browse(method_ids).filtered(lambda m: m.type in ("cash", "bank"))
        config = self.create({
            "name": name,
            "company_id": company.id,
            "journal_id": journal.id,
            "payment_method_ids": [(6, 0, methods.ids)],
            "picking_type_id": warehouse.pos_type_id.id or warehouse.out_type_id.id,
        })
        return config.id

    def algharb_pos_open(self, opening_cash=0.0):
        """Opens the till's session (Odoo's opening control) with the cash counted in the drawer."""
        self.ensure_one()
        self._algharb_check_user()
        if self.company_id != self.env.company:
            raise UserError(self.env._("This till is not one of the company's."))
        try:
            opening_cash = float(opening_cash or 0)
        except (TypeError, ValueError):
            opening_cash = -1
        if opening_cash < 0:
            raise UserError(self.env._("Enter the cash in the drawer (0 or more)."))
        if not self.current_session_id:
            self.open_ui()
        session = self.current_session_id
        if session.state == "opening_control":
            session.set_opening_control(opening_cash, "")
        return session.id

    # ------------------------------------------------------------------ the day at a glance
    @api.model
    def _algharb_day(self):
        """Start and end (UTC) of today in the shop's time zone."""
        tz = pytz.timezone(self.env.user.tz or "Africa/Casablanca")
        start = tz.localize(datetime.combine(datetime.now(tz).date(), time.min))
        return (start.astimezone(pytz.utc).replace(tzinfo=None),
                (start + timedelta(days=1)).astimezone(pytz.utc).replace(tzinfo=None))

    @api.model
    def algharb_pos_today(self):
        """The shop's home page: today's sales and takings, the cash in the drawers, what customers owe."""
        self._algharb_check_user()
        company = self.env.company
        currency = company.currency_id
        start, end = self._algharb_day()
        orders = self.env["pos.order"].search([
            ("company_id", "=", company.id), ("date_order", ">=", start), ("date_order", "<", end),
            ("state", "in", ("paid", "done", "invoiced"))])
        by_type = {"cash": 0.0, "bank": 0.0, "pay_later": 0.0}
        for payment in orders.payment_ids:
            kind = payment.payment_method_id.type
            by_type[kind] = by_type.get(kind, 0.0) + payment.amount
        debts = self.env["algharb.pos.debt.payment"].search([
            ("company_id", "=", company.id), ("date", ">=", start), ("date", "<", end)])
        sessions = self.env["pos.session"].search([("company_id", "=", company.id), ("state", "=", "opened")])
        balances = self.env["res.partner"]._algharb_debts()
        owed = {p: b for p, b in balances.items() if currency.compare_amounts(b, 0) > 0}
        top = sorted(owed.items(), key=lambda i: -i[1])[:5]
        return {
            "sales": currency.round(sum(orders.mapped("amount_total"))),
            "orders": len(orders.filtered(lambda o: not o.refunded_order_id)),
            "cash": currency.round(by_type["cash"]),
            "card": currency.round(by_type["bank"]),
            "credit": currency.round(by_type["pay_later"]),
            "debts_paid": currency.round(sum(debts.mapped("amount"))),
            "debts_total": currency.round(sum(owed.values())),
            "debtors": len(owed),
            "top_debtors": [{"id": p.id, "name": p.name, "phone": p.phone or "", "balance": currency.round(b)}
                            for p, b in top],
            "tills": [{"id": s.id, "register": s.config_id.name, "user": s.user_id.name, "start": _dt(s.start_at),
                       "cash": s._algharb_cash_expected()} for s in sessions],
            "currency": currency.name,
        }
