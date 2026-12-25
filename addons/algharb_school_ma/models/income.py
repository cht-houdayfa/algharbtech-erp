from odoo import fields, models

# Services revenue (CGNC 7124), one account per fee so that each shows on its own in the books.
INCOME_CODES = {
    "tuition": "712431",
    "registration": "712432",
    "transport": "712433",
    "canteen": "712434",
    "insurance": "712435",
    "other": "712430",
}


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_income_tuition_id = fields.Many2one(
        "account.account", string="Tuition Revenue Account", domain=[("account_type", "=", "income")])
    algharb_school_income_registration_id = fields.Many2one(
        "account.account", string="Registration Revenue Account", domain=[("account_type", "=", "income")])
    algharb_school_income_transport_id = fields.Many2one(
        "account.account", string="Transport Revenue Account", domain=[("account_type", "=", "income")])
    algharb_school_income_canteen_id = fields.Many2one(
        "account.account", string="Canteen Revenue Account", domain=[("account_type", "=", "income")])
    # The accountant may prefer a third-party account (premiums collected for the insurer) to a revenue one.
    algharb_school_income_insurance_id = fields.Many2one(
        "account.account", string="Insurance Account",
        domain=[("account_type", "in", ("income", "income_other", "liability_current"))],
        help="To be confirmed by your chartered accountant.")
    algharb_school_income_other_id = fields.Many2one(
        "account.account", string="Other School Revenue Account", domain=[("account_type", "=", "income")])

    def _algharb_income_names(self, lang):
        env = self.with_context(lang=lang).env
        return {
            "tuition": env._("School services - Tuition"),
            "registration": env._("School services - Registration"),
            "transport": env._("School services - Transport"),
            "canteen": env._("School services - Canteen"),
            "insurance": env._("School services - Insurance"),
            "other": env._("Services Provided"),
        }

    def _algharb_income_vals(self, kind):
        """{"account_id": ...} for an invoice line of this fee. The account is the one set on the company, else
        it is found or opened under 7124 (Moroccan chart only; otherwise Odoo's default account applies)."""
        self.ensure_one()
        field = f"algharb_school_income_{kind}_id"
        account = self.sudo()[field]
        if not account:
            if self.sudo().chart_template != "ma":
                return {}
            Account = self.env["account.account"].sudo().with_company(self)
            code = INCOME_CODES[kind]
            account = Account.search([("company_ids", "in", self.id), ("code", "=", code)], limit=1)
            if not account:
                account = Account.create({
                    "code": code, "name": self._algharb_income_names("en_US")[kind], "account_type": "income",
                    "company_ids": [(6, 0, self.ids)],
                })
                langs = [code for code, _name in self.env["res.lang"].get_installed() if code != "en_US"]
                account.update_field_translations(
                    "name", {lang: self._algharb_income_names(lang)[kind] for lang in langs})
            self.sudo()[field] = account
        return {"account_id": account.id}
