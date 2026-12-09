from num2words import num2words

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.words import amount_in_words

PAYMENT_MODES = [
    ("transfer", "Bank Transfer"),
    ("check", "Check"),
    ("bill", "Bill of Exchange (LCN)"),
    ("cash", "Cash"),
    ("card", "Card"),
    ("direct_debit", "Direct Debit"),
    ("other", "Other"),
]


class AccountMove(models.Model):
    _inherit = "account.move"

    ma_payment_mode = fields.Selection(
        PAYMENT_MODES, string="Payment Method",
        help="Printed on the invoice, as required by the Moroccan tax code (art. 145).",
    )

    @api.depends("amount_total", "currency_id")
    def _compute_amount_total_words(self):
        """Total in words as Moroccan invoices write it, in the language the invoice is printed in."""
        super()._compute_amount_total_words()
        for move in self:
            currency = move.currency_id
            words = amount_in_words(move.amount_total, currency.name, self.env.lang, num2words,
                                    (currency.currency_unit_label, currency.currency_subunit_label))
            if words:
                move.amount_total_words = words

    def _algharb_ma_missing_mentions(self):
        """Mandatory invoice mentions (CGI art. 145-III) missing on a Moroccan customer invoice."""
        self.ensure_one()
        missing = []
        seller = self.company_id.partner_id
        if not seller.ma_ice:
            missing.append(self.env._("the ICE of your company"))
        if not seller.ma_if:
            missing.append(self.env._("the tax identifier (IF) of your company"))
        customer = self.commercial_partner_id
        # The ICE is a Moroccan identifier: a company abroad (export invoices) has none.
        abroad = customer.country_id and customer.country_id.code != "MA"
        if customer.is_company and not customer.ma_ice and not abroad:
            missing.append(self.env._("the ICE of the customer %(name)s", name=customer.name))
        return missing

    def _post(self, soft=True):
        for move in self:
            if move.is_sale_document(include_receipts=False) and move.company_id.account_fiscal_country_id.code == "MA":
                missing = move._algharb_ma_missing_mentions()
                if missing:
                    raise UserError(self.env._(
                        "This invoice cannot be posted without %(items)s (mandatory under Moroccan law).",
                        items=", ".join(missing),
                    ))
        return super()._post(soft=soft)
