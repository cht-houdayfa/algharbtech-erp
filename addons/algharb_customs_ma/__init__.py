from . import models


def post_init_hook(env):
    """Average cost (CMUP), which landed costs need, on product categories of companies with no stock moved yet."""
    if env["stock.move"].search_count([("state", "=", "done")], limit=1):
        return
    for company in env["res.company"].search([]):
        categories = env["product.category"].with_company(company).search([])
        categories.filtered(lambda c: c.property_cost_method == "standard").write({"property_cost_method": "average"})
