# The pure payroll engine (lib/ma_payroll.py) is also tested without Odoo,
# so the Odoo models are only loaded when Odoo imports this addon.
if __name__.startswith("odoo.addons."):
    from . import controllers
    from . import models
