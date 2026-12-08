from odoo import http
from odoo.exceptions import UserError
from odoo.http import request

MIN_PASSWORD = 8


class AlgharbInvite(http.Controller):
    def _partner(self, token):
        try:
            partner = request.env["res.partner"].sudo()._get_partner_from_token(str(token or ""))
        except (ValueError, TypeError):  # not a token at all (binascii.Error is a ValueError)
            return None
        if not partner or not partner.user_ids.filtered(lambda u: u.active and not u.share):
            return None
        return partner

    @http.route("/algharb/invite/info", type="jsonrpc", auth="public", methods=["POST"])
    def invite_info(self, token=None):
        """Who an invitation link is for, so the frontend can greet the person."""
        partner = self._partner(token)
        if not partner:
            return {"ok": False, "error": "invalid"}
        user = partner.user_ids[0]
        return {"ok": True, "name": user.name, "login": user.login, "company": user.company_id.name}

    @http.route("/algharb/invite/accept", type="jsonrpc", auth="public", methods=["POST"])
    def invite_accept(self, token=None, password=None):
        """Sets the invited user's password; the token stops working once used."""
        if not self._partner(token):
            return {"ok": False, "error": "invalid"}
        password = str(password or "")
        if len(password) < MIN_PASSWORD:
            return {"ok": False, "error": "short"}
        try:
            login, _password = request.env["res.users"].sudo().signup({"password": password}, str(token))
        except UserError:
            return {"ok": False, "error": "invalid"}
        return {"ok": True, "login": login}
