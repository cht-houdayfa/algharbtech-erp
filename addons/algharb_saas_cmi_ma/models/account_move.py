from odoo import models


class AccountMove(models.Model):
    _inherit = "account.move"

    def _algharb_pay_path(self, lang="fr"):
        """Public payment page of a subscription invoice, on the public site: /fr/pay/12?token=..."""
        self.ensure_one()
        self._portal_ensure_token()
        return f"/{lang}/pay/{self.id}?token={self.access_token}"

    def _algharb_public_summary(self):
        """What the public payment page shows: no more than the invoice itself says."""
        self.ensure_one()
        company = self.company_id
        bank = company.partner_id.bank_ids[:1]
        Tx = self.env["algharb.cmi.transaction"]
        last = Tx.sudo().search([("move_id", "=", self.id)], limit=1)
        return {
            "id": self.id,
            "number": self.name,
            "date": self.invoice_date and self.invoice_date.isoformat(),
            "due": self.invoice_date_due and self.invoice_date_due.isoformat(),
            "untaxed": self.amount_untaxed,
            "total": self.amount_total,
            "residual": self.amount_residual,
            "paid": self.payment_state in ("paid", "in_payment") or self.currency_id.is_zero(self.amount_residual),
            "customer": self.partner_id.name,
            "address": self.algharb_tenant_id.slug or "",
            "lines": [line.name for line in self.invoice_line_ids if line.display_type == "product"],
            "seller": company.name,
            "bank": {"name": bank.bank_id.name or "", "account": bank.acc_number or "", "holder": company.name} if bank else None,
            "reference": self.payment_reference or self.name,
            "card": Tx._cmi_ready(),
            "lastCard": last.state if last else "",
        }
