from . import test_ma_payroll, test_ma_cnss_ebds, test_ma_gross, test_ma_simpl_ir, test_ma_elements

# Odoo tests need the server; plain `python3 -m unittest` only runs the engine tests.
if __name__.startswith("odoo.addons."):
    from . import test_payslip, test_cnss_declaration, test_ir_declaration, test_payroll_api, test_declarations_api, test_elements
