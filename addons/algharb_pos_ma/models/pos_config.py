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
        """Cash and card: the frontend does not sell on customer account."""
        self.ensure_one()
        return self.payment_method_ids.filtered(lambda m: m.type in ("cash", "bank")).sorted(
            lambda m: (m.type != "cash", m.sequence, m.id))

    def _algharb_row(self):
        self.ensure_one()
        session = self.current_session_id
        return {
            "id": self.id,
            "name": self.name,
            "warehouse": self.picking_type_id.warehouse_id.name or "",
            "session": session._algharb_summary() if session else False,
            "methods": [{"id": m.id, "name": m.name, "type": m.type} for m in self._algharb_methods()],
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
