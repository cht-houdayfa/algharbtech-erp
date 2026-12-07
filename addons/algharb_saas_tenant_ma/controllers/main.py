from odoo import http
from odoo.http import request


class AlgharbSubscriptionStatus(http.Controller):
    @http.route("/algharb/saas/status", type="jsonrpc", auth="public", methods=["POST"])
    def status(self):
        """Subscription state of this company's database, for the login page (no personal data)."""
        info = request.env["res.users"].sudo()._algharb_subscription()
        return {"state": info["state"], "trialEnd": info["trialEnd"]}
