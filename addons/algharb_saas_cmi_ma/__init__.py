# The models only load under Odoo (the CMI helpers live in algharb_cmi_ma).
if __name__.startswith("odoo.addons."):
    from . import controllers, models
    from .hooks import post_init_hook  # noqa: F401
