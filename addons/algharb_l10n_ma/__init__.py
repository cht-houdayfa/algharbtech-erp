from . import models
from . import controllers


def post_init_hook(env):
    env["res.company"].search([("chart_template", "=", "ma")])._algharb_activate_ma_sale_taxes()
