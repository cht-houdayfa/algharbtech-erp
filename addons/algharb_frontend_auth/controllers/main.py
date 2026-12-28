import re
import secrets
from datetime import datetime, timedelta

from odoo import http
from odoo.exceptions import AccessDenied
from odoo.http import request

KEY_PREFIX = "Algharb frontend"
SESSION_HOURS = 12
# The crew app on a bus driver's or attendant's phone stays signed in this long (the school can sign it out at
# any time by closing the crew member's sessions, which removes their keys).
APP_DAYS = 30


class AlgharbFrontendAuth(http.Controller):
    @http.route("/algharb/auth/token", type="jsonrpc", auth="user", methods=["POST"])
    def issue_token(self, app=False):
        """Issue a short-lived API key for the user of the current (password-authenticated) session.

        The frontend calls this right after /web/session/authenticate, keeps the key
        server-side in an encrypted cookie, and destroys the Odoo session.
        With app=True (the crew app on a phone), a bus crew member's key lasts APP_DAYS
        instead; anyone else still gets the short key.
        """
        user = request.env.user
        area = user._algharb_frontend_area()
        # "clock": an employee's account for clocking in from their phone, which should not ask for the
        # password every morning; it only reaches their own clock page and only from their registered phone.
        long_lived = (bool(app) and area == "crew") or area == "clock"
        name = f"{KEY_PREFIX} {'app ' if long_lived else ''}{secrets.token_hex(4)}"
        expires = datetime.now() + (timedelta(days=APP_DAYS) if long_lived else timedelta(hours=SESSION_HOURS))
        keys = request.env["res.users.apikeys"]
        # Beyond what the user's groups allow on their own (a day for portal users), so in sudo; still their key.
        key = (keys.sudo() if long_lived else keys)._generate(scope="rpc", name=name, expiration_date=expires)
        key_id = keys.search([("user_id", "=", user.id), ("name", "=", name)], limit=1).id
        return {
            "key": key,
            "key_id": key_id,
            "expires": expires.isoformat(),
            "uid": user.id,
            "name": user.name,
            "company": user.company_id.name,
            "lang": user.lang,
            # Portal users (e.g. parents of a school) get their own area of the frontend.
            "portal": user._is_portal(),
            # The area of the frontend to open: "parent", "teacher" or None (the staff's dashboard).
            "area": user._algharb_frontend_area(),
        }

    @http.route("/algharb/auth/totp", type="jsonrpc", auth="public", methods=["POST"])
    def verify_totp(self, code):
        """Second login step for users with two-factor authentication.

        Same checks as Odoo's /web/login/totp (login cooldown included), but as JSON
        for the frontend. On success the session is finalized for the user.
        """
        pre_uid = request.session.get("pre_uid")
        if not pre_uid or request.session.uid:
            return {"ok": False, "error": "no_pending_login"}
        user = request.env["res.users"].browse(pre_uid)
        try:
            token = int(re.sub(r"\s", "", str(code)))
        except ValueError:
            return {"ok": False, "error": "invalid"}
        try:
            with user._assert_can_auth(user=user.id):
                user._check_credentials({"type": user._mfa_type(), "token": token}, {"interactive": True})
        except AccessDenied:
            return {"ok": False, "error": "invalid"}
        request.session.finalize(request.env)
        return {"ok": True}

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
