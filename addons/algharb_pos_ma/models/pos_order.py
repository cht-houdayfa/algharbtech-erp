from odoo import fields, models
from odoo.exceptions import UserError

from .pos_config import _dt


class PosOrder(models.Model):
    _inherit = "pos.order"

    def _algharb_tax_rows(self):
        """VAT per rate over these orders: base and amount, as on a Moroccan receipt."""
        rows = {}
        currency = self.currency_id[:1] or self.env.company.currency_id
        for line in self.lines:
            # Odoo keeps a refund's line amounts positive (quantity negative): sign them back.
            sign = -1 if line.order_id.is_refund else 1
            taxes = line.tax_ids_after_fiscal_position
            rate = sum(t.amount for t in taxes if t.amount_type == "percent")
            row = rows.setdefault(rate, {"rate": rate, "base": 0.0, "amount": 0.0})
            row["base"] += sign * line.price_subtotal
            row["amount"] += sign * (line.price_subtotal_incl - line.price_subtotal)
        return [{**r, "base": currency.round(r["base"]), "amount": currency.round(r["amount"])}
                for r in sorted(rows.values(), key=lambda r: r["rate"])]

    def algharb_pos_ticket(self):
        """The receipt: company identifiers (ICE, IF, RC), lines VAT included, VAT per rate, payments, change."""
        self.ensure_one()
        self.config_id._algharb_check_user()
        if self.company_id != self.env.company:
            raise UserError(self.env._("This sale is not one of the company's."))
        company = self.company_id
        partner = company.partner_id
        return {
            "id": self.id,
            "name": self.pos_reference or self.name,
            "date": _dt(self.date_order),
            "register": self.config_id.name,
            "session_id": self.session_id.id,
            "session": self.session_id.name,
            "cashier": self.user_id.name,
            "customer": self.partner_id.name or "",
            "company": {
                "name": company.name,
                "street": ", ".join(filter(None, [partner.street, partner.street2])),
                "city": " ".join(filter(None, [partner.zip, partner.city])),
                "phone": partner.phone or "",
                "ice": partner.ma_ice or "",
                "if": partner.ma_if or "",
                "rc": partner.ma_rc or "",
            },
            "refund": bool(self.refunded_order_id),
            "refunded_order": {"id": self.refunded_order_id.id, "name": self.refunded_order_id.pos_reference or self.refunded_order_id.name}
            if self.refunded_order_id else False,
            "refunds": [{"id": r.id, "name": r.pos_reference or r.name} for r in self._algharb_refund_orders()],
            "invoice": {"id": self.account_move.id, "name": self.account_move.name} if self.account_move else False,
            "customer_ice": self.partner_id.ma_ice or "",
            "can_refund": bool(not self.refunded_order_id and self.config_id.current_session_id.state == "opened"
                               and any(l.qty - l.refunded_qty > 0 for l in self.lines)),
            "lines": [{  # a refund's line amounts are positive in Odoo, its quantities negative
                "id": line.id, "refundable": max(line.qty - line.refunded_qty, 0) if not self.refunded_order_id else 0,
                "lot": ", ".join(line.pack_lot_ids.mapped("lot_name")),
                "name": line.full_product_name or line.product_id.name, "qty": line.qty, "discount": line.discount,
                "unit": self.currency_id.round(abs(line.price_subtotal_incl / line.qty)) if line.qty else 0.0,
                "total": -line.price_subtotal_incl if self.is_refund else line.price_subtotal_incl, "uom": line.product_uom_id.name,
                "weighed": line.product_id._algharb_weighed(),
            } for line in self.lines],
            "taxes": self._algharb_tax_rows(),
            "untaxed": self.currency_id.round(self.amount_total - self.amount_tax),
            "tax": self.amount_tax,
            "total": self.amount_total,
            "payments": [{"method": p.payment_method_id.name, "type": p.payment_method_id.type, "amount": p.amount}
                         for p in self.payment_ids if not p.is_change],
            "methods": [{"id": m.id, "name": m.name, "type": m.type} for m in self.config_id._algharb_methods()
                        if m.type != "pay_later" or self.partner_id],
            "change": self.amount_return,
            # What the customer owes now, on a sale that touched their account.
            "balance": self.partner_id._algharb_debt_balance()
            if self.payment_ids.filtered(lambda p: p.payment_method_id.type == "pay_later") else False,
            "currency": self.currency_id.name,
        }

    def _algharb_refund_orders(self):
        self.ensure_one()
        return self.env["pos.order"].search([("lines.refunded_orderline_id.order_id", "=", self.id)], order="id")

    def algharb_pos_refund(self, quantities, method_id):
        """Products brought back: Odoo's refund order in the till's open session, for the quantities given
        per receipt line, paid back in cash or by card. Returns the refund receipt.

        quantities: {line id: quantity to refund}."""
        self.ensure_one()
        self.config_id._algharb_check_user()
        if self.company_id != self.env.company:
            raise UserError(self.env._("This sale is not one of the company's."))
        if self.refunded_order_id:
            raise UserError(self.env._("A refund cannot be refunded."))
        session = self.config_id.current_session_id
        if not session or session.state != "opened":
            raise UserError(self.env._("Open the till %s to refund.", self.config_id.name))
        method = self.config_id._algharb_methods().filtered(lambda m: m.id == int(method_id or 0))
        if not method:
            raise UserError(self.env._("Choose a payment method of this till."))
        if method.type == "pay_later" and not self.partner_id:
            raise UserError(self.env._("Only a sale to a known customer can be refunded on their account."))
        wanted = {}
        for key, value in (quantities or {}).items():
            try:
                qty = float(value or 0)
            except (TypeError, ValueError):
                qty = -1
            line = self.lines.filtered(lambda l: l.id == int(key))
            if not line or qty < 0:
                raise UserError(self.env._("Enter quantities of this receipt's lines."))
            if qty > line.qty - line.refunded_qty + 1e-6:
                raise UserError(self.env._("Only %(qty)s %(product)s can still be refunded.",
                                           qty=line.qty - line.refunded_qty, product=line.product_id.display_name))
            if qty:
                wanted[line.id] = qty
        if not wanted:
            raise UserError(self.env._("Enter the quantities brought back."))
        refund = self._refund()
        for line in refund.lines:
            qty = wanted.get(line.refunded_orderline_id.id, 0)
            if not qty:
                line.unlink()
                continue
            if line.pack_lot_ids and line.product_id.tracking == "serial":
                line.pack_lot_ids[int(qty):].unlink()
            line.qty = -qty
            line._onchange_amount_line_all()
        refund._compute_prices()
        refund.add_payment({"pos_order_id": refund.id, "amount": refund.amount_total, "payment_method_id": method.id,
                            "payment_date": fields.Datetime.now()})
        refund._process_saved_order(False)
        return refund.algharb_pos_ticket()
