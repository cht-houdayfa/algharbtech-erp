from odoo import fields, models

# VAT on fixed assets (deduction statement lines 163 at 20%, 160 at 10%), recovered on 34551.
MA_ASSET_PURCHASE_TAXES = {20: "vat_in_20_163", 10: "vat_in_10_160"}


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_car_cap = fields.Monetary(
        string="Passenger car deductible cap (TTC)", currency_field="currency_id", default=400000,
        help="Depreciation of a passenger car is deductible on this value at most (CGI art. 10, as amended by the 2025 finance law).",
    )

    def _algharb_activate_ma_asset_taxes(self):
        for company in self:
            for suffix in MA_ASSET_PURCHASE_TAXES.values():
                tax = company.sudo()._algharb_ma_tax(suffix)
                if tax and not tax.active:
                    tax.active = True

    def algharb_ma_purchase_taxes(self):
        result = super().algharb_ma_purchase_taxes()
        company = self[:1] or self.env.company
        for rate, suffix in MA_ASSET_PURCHASE_TAXES.items():
            tax = company.sudo()._algharb_ma_tax(suffix)
            if tax and tax.active:
                result[f"assets_{rate}"] = tax.id
        return result
