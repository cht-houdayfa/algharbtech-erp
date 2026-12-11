from odoo import models


class ResUsers(models.Model):
    _inherit = "res.users"

    def _algharb_frontend_area(self):
        """The area of the web frontend the user lands in after login: "parent" for portal users,
        None for the staff's dashboard. Other modules add theirs (e.g. the school's teachers)."""
        self.ensure_one()
        return "parent" if self._is_portal() else None
