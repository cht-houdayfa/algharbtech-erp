from odoo import models

from .common import CLOCK


class ResUsers(models.Model):
    _inherit = "res.users"

    def _algharb_frontend_area(self):
        """An account made only for clocking in lands on the clock page. Accounts that already have an area of
        their own (teachers, bus crews, parents with children) keep it."""
        area = super()._algharb_frontend_area()
        if area in (None, "parent") and self.has_group(CLOCK) \
                and self.env["algharb.attendance.mobile"].sudo().search_count(
                    [("user_id", "=", self.id), ("portal_account", "=", True)]):
            return "clock"
        return area
