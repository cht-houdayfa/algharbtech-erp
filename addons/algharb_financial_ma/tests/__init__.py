from . import test_ma_statements

if __name__.startswith("odoo.addons."):
    from . import test_financial_statement, test_financial_api
