# The pure leave rules (lib/ma_leave.py) are also tested without Odoo,
# so the Odoo models are only loaded when Odoo imports this addon.
if __name__.startswith("odoo.addons."):
    from . import controllers
    from . import lib
    from . import models
