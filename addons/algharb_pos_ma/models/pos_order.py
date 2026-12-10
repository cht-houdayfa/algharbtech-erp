from odoo import models
from odoo.exceptions import UserError

from .pos_config import _dt


class PosOrder(models.Model):
    _inherit = "pos.order"

    def _algharb_tax_rows(self):
        """VAT per rate over these orders: base and amount, as on a Moroccan receipt."""
        rows = {}
        currency = self.currency_id[:1] or self.env.company.currency_id
        for line in self.lines:
            taxes = line.tax_ids_after_fiscal_position
            rate = sum(t.amount for t in taxes if t.amount_type == "percent")
            row = rows.setdefault(rate, {"rate": rate, "base": 0.0, "amount": 0.0})
            row["base"] += line.price_subtotal
            row["amount"] += line.price_subtotal_incl - line.price_subtotal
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
            "lines": [{
                "name": line.full_product_name or line.product_id.name, "qty": line.qty, "discount": line.discount,
                "unit": self.currency_id.round(line.price_subtotal_incl / line.qty) if line.qty else 0.0,
                "total": line.price_subtotal_incl, "uom": line.product_uom_id.name,
            } for line in self.lines],
            "taxes": self._algharb_tax_rows(),
            "untaxed": self.currency_id.round(self.amount_total - self.amount_tax),
            "tax": self.amount_tax,
            "total": self.amount_total,
            "payments": [{"method": p.payment_method_id.name, "type": p.payment_method_id.type, "amount": p.amount}
                         for p in self.payment_ids if not p.is_change],
            "change": self.amount_return,
            "currency": self.currency_id.name,
        }
