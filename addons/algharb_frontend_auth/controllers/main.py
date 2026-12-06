import secrets
from datetime import datetime, timedelta

from odoo import http
from odoo.http import request

KEY_PREFIX = "Algharb frontend"
SESSION_HOURS = 12


class AlgharbFrontendAuth(http.Controller):
    @http.route("/algharb/auth/token", type="jsonrpc", auth="user", methods=["POST"])
    def issue_token(self):
        """Issue a short-lived API key for the user of the current (password-authenticated) session.

        The frontend calls this right after /web/session/authenticate, keeps the key
        server-side in an encrypted cookie, and destroys the Odoo session.
        """
        user = request.env.user
        name = f"{KEY_PREFIX} {secrets.token_hex(4)}"
        expires = datetime.now() + timedelta(hours=SESSION_HOURS)
        keys = request.env["res.users.apikeys"]
        key = keys._generate(scope="rpc", name=name, expiration_date=expires)
        key_id = keys.search([("user_id", "=", user.id), ("name", "=", name)], limit=1).id
        return {
            "key": key,
            "key_id": key_id,
            "expires": expires.isoformat(),
            "uid": user.id,
            "name": user.name,
            "lang": user.lang,
        }

    @http.route("/algharb/auth/revoke", type="jsonrpc", auth="bearer", methods=["POST"])
    def revoke_token(self, key_id):
        """Delete one of the caller's own frontend keys (used at logout).

        The standard remove() asks for an interactive identity check; here the caller
        already proved possession of a key, and only keys this module issued can go.
        """
        key = request.env["res.users.apikeys"].search([
            ("id", "=", int(key_id)),
            ("user_id", "=", request.env.uid),
            ("name", "=like", f"{KEY_PREFIX} %"),
        ])
        key._remove()
        return {"revoked": bool(key)}
