# lib/ is also tested without Odoo, so the models only load under Odoo.
if __name__.startswith("odoo.addons."):
    from . import models
    from . import controllers


def post_init_hook(env):
    companies = env["res.company"].search([("chart_template", "=", "ma")])
    companies._algharb_activate_ma_sale_taxes()
    companies._algharb_activate_ma_purchase_taxes()
    companies.display_invoice_amount_total_words = True
