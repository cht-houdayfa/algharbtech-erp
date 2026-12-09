from odoo import models

# Standard Moroccan VAT rates from 1 January 2026: 20% (normal), 10% (reduced), exempt.
# Odoo's l10n_ma ships the 10% and exempt taxes archived; we activate the general ones.
MA_STANDARD_SALE_TAXES = {
    20: "vat_out_20_80",
    10: "vat_out_10_118",
    0: "vat_out_0_30",
}

# Purchase taxes the frontend offers, by nature of the purchase and rate. Their codes are the
# lines of the deduction statement (140 services, 146/150 goods other than fixed assets).
MA_STANDARD_PURCHASE_TAXES = {
    ("goods", 20): "vat_in_20_146",
    ("goods", 10): "vat_in_10_150",
    ("services", 20): "vat_in_20_140",
    ("services", 10): "vat_in_10_153",
}

# Latin journal codes, so invoice numbers (e.g. FAC/2026/00001) stay valid for
# DGI e-invoicing even when the installing user works in Arabic.
MA_JOURNAL_CODES = {"sale": "FAC", "purchase": "ACH", "bank": "BNK", "cash": "CSH", "general": "OD"}


class AccountChartTemplate(models.AbstractModel):
    _inherit = "account.chart.template"

    def _post_load_data(self, template_code, company, template_data):
        result = super()._post_load_data(template_code, company, template_data)
        if template_code == "ma":
            company._algharb_activate_ma_sale_taxes()
            company._algharb_activate_ma_purchase_taxes()
            company.display_invoice_amount_total_words = True  # customary on Moroccan invoices
            self._algharb_latin_journal_codes(company)
        return result

    def _algharb_latin_journal_codes(self, company):
        journals = self.env["account.journal"].search([("company_id", "=", company.id)])
        used = set(journals.mapped("code"))
        for journal in journals:
            if journal.code.isascii() or journal.type not in MA_JOURNAL_CODES:
                continue
            base = MA_JOURNAL_CODES[journal.type]
            code, n = base, 1
            while code in used:
                n += 1
                code = f"{base}{n}"
            used.add(code)
            journal.code = code
