from odoo import fields, models

from .account_chart_template import MA_STANDARD_PURCHASE_TAXES, MA_STANDARD_SALE_TAXES


class ResCompany(models.Model):
    _inherit = "res.company"

    ma_legal_form = fields.Char(string="Legal Form", help="e.g. SARL, SA, SARL AU. Printed on invoices.")
    ma_capital = fields.Monetary(string="Share Capital", currency_field="currency_id")

    def _algharb_ma_tax(self, xml_suffix):
        return self.env.ref(f"account.{self.id}_{xml_suffix}", raise_if_not_found=False)

    def _algharb_activate_ma_sale_taxes(self):
        for company in self:
            for suffix in MA_STANDARD_SALE_TAXES.values():
                tax = company.sudo()._algharb_ma_tax(suffix)
                if tax and not tax.active:
                    tax.active = True

    def _algharb_activate_ma_purchase_taxes(self):
        for company in self:
            for suffix in MA_STANDARD_PURCHASE_TAXES.values():
                tax = company.sudo()._algharb_ma_tax(suffix)
                if tax and not tax.active:
                    tax.active = True

    def algharb_ma_purchase_taxes(self):
        """Return {"goods_20": tax_id, ...} for the purchase taxes offered by the frontend."""
        company = self[:1] or self.env.company
        result = {}
        for (nature, rate), suffix in MA_STANDARD_PURCHASE_TAXES.items():
            # sudo: buyers and salespeople without accounting rights still need the tax ids for their lines.
            tax = company.sudo()._algharb_ma_tax(suffix)
            if tax and tax.active:
                result[f"{nature}_{rate}"] = tax.id
        return result

    def algharb_ma_sale_taxes(self):
        """Return {rate: tax_id} for the standard 2026 sale rates (used by the frontend).

        Called on a company record, or on an empty recordset for the user's current company.
        """
        company = self[:1] or self.env.company
        result = {}
        for rate, suffix in MA_STANDARD_SALE_TAXES.items():
            tax = company.sudo()._algharb_ma_tax(suffix)
            if tax and tax.active:
                result[str(rate)] = tax.id
        return result
