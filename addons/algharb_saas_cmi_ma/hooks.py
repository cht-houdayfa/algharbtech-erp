def post_init_hook(env):
    """A bank journal for card payments received through CMI, in each company that has a chart."""
    for company in env["res.company"].search([("chart_template", "!=", False)]):
        Journal = env["account.journal"].with_company(company)
        if not Journal.search([("code", "=", "CMI"), ("company_id", "=", company.id)], limit=1):
            Journal.create({"name": "CMI (cartes)", "code": "CMI", "type": "bank", "company_id": company.id})
