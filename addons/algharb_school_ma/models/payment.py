from odoo import models

try:
    from num2words import num2words
except ImportError:  # pragma: no cover - an Odoo requirement
    num2words = None

from odoo.addons.algharb_l10n_ma.lib.words import amount_in_words


class AccountPayment(models.Model):
    _inherit = "account.payment"

    def _algharb_school_receipt(self):
        """What the school receipt prints: the invoices settled, the pupils, the amount in words, the balance left."""
        self.ensure_one()
        invoices = self.reconciled_invoice_ids or self.invoice_ids
        charges = self.env["algharb.school.charge"].sudo().search([("move_id", "in", invoices.ids)])
        children = charges.student_id.mapped("name") or self.env["algharb.student"].sudo().search(
            [("guardian_id", "=", self.partner_id.id)]).mapped("name")
        currency = self.currency_id
        words = amount_in_words(self.amount, currency.name, self.env.lang, num2words,
                                (currency.currency_unit_label, currency.currency_subunit_label)) if num2words else ""
        lines = self.env["account.move.line"].search([
            ("company_id", "=", self.company_id.id), ("partner_id", "=", self.partner_id.id),
            ("parent_state", "=", "posted"), ("account_id.account_type", "=", "asset_receivable"),
            ("reconciled", "=", False)])
        return {"invoices": invoices, "children": sorted(set(children)), "words": words,
                "balance": sum(lines.mapped("amount_residual"))}
