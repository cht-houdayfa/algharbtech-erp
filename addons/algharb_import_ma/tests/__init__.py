from . import test_ma_import

if __name__.startswith("odoo.addons."):
    from . import test_import_api
    from . import test_opening
    from . import test_import_employees
