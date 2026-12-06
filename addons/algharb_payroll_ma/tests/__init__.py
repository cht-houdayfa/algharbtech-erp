from . import test_ma_payroll, test_ma_cnss_ebds

# Odoo tests need the server; plain `python3 -m unittest` only runs the engine tests.
if __name__.startswith("odoo.addons."):
    from . import test_payslip, test_cnss_declaration
