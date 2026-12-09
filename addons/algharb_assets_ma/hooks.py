def post_init_hook(env):
    """Asset categories and the VAT on fixed assets for the Moroccan companies already set up."""
    for company in env["res.company"].search([]):
        if company.chart_template == "ma":
            env["algharb.asset.category"]._algharb_ensure_defaults(company)
            company._algharb_activate_ma_asset_taxes()
