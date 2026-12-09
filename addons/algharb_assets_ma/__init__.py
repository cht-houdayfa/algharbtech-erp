# lib/depreciation.py is also tested without Odoo, so the models only load under Odoo.
if __name__.startswith("odoo.addons."):
    from . import models
    from .hooks import post_init_hook
