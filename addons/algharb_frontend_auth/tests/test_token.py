import base64
import json
import time

from odoo.addons.auth_totp.models.totp import hotp

from odoo.tests import HttpCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestFrontendToken(HttpCase):
    def _jsonrpc(self, url, params=None):
        res = self.url_open(url, data=json.dumps({"jsonrpc": "2.0", "method": "call", "params": params or {}}),
                            headers={"Content-Type": "application/json"})
        return res.json()

    def test_token_requires_login(self):
        body = self._jsonrpc("/algharb/auth/token")
        self.assertIn("error", body)

    def test_token_works_on_json2_as_that_user_and_can_be_removed(self):
        user = new_test_user(self.env, login="salma", password="salma-pass-2026", groups="base.group_user")
        self.authenticate("salma", "salma-pass-2026")
        result = self._jsonrpc("/algharb/auth/token")["result"]
        self.assertEqual(result["uid"], user.id)
        self.assertTrue(result["key_id"])
        self.assertIsNone(result["area"])  # staff land on the dashboard
        self.logout()

        bearer = {"Authorization": f"Bearer {result['key']}", "Content-Type": "application/json"}
        me = self.url_open("/json/2/res.users/read", data=json.dumps({"ids": [user.id], "fields": ["login"]}), headers=bearer)
        self.assertEqual(me.json()[0]["login"], "salma")

        removed = self.url_open("/algharb/auth/revoke", headers=bearer, data=json.dumps(
            {"jsonrpc": "2.0", "method": "call", "params": {"key_id": result["key_id"]}}))
        self.assertEqual(removed.json().get("result"), {"revoked": True}, removed.text)
        again = self.url_open("/json/2/res.users/read", data=json.dumps({"ids": [user.id], "fields": ["login"]}), headers=bearer)
        self.assertEqual(again.status_code, 401)

    def test_cannot_revoke_someone_elses_key(self):
        a = new_test_user(self.env, login="amine", password="amine-pass-2026", groups="base.group_user")
        b = new_test_user(self.env, login="nora", password="nora-pass-2026", groups="base.group_user")
        keys = {}
        for user, pwd in ((a, "amine-pass-2026"), (b, "nora-pass-2026")):
            self.authenticate(user.login, pwd)
            keys[user.login] = self._jsonrpc("/algharb/auth/token")["result"]
            self.logout()
        bearer = {"Authorization": f"Bearer {keys['amine']['key']}", "Content-Type": "application/json"}
        res = self.url_open("/algharb/auth/revoke", headers=bearer, data=json.dumps(
            {"jsonrpc": "2.0", "method": "call", "params": {"key_id": keys["nora"]["key_id"]}}))
        self.assertEqual(res.json().get("result"), {"revoked": False})
        self.assertTrue(self.env["res.users.apikeys"].sudo().browse(keys["nora"]["key_id"]).exists())


@tagged("post_install", "-at_install")
class TestFrontendTotp(HttpCase):
    SECRET = "IRXWM5LTONQXEZLDOJSXIZLU"

    def _call(self, url, params=None):
        res = self.url_open(url, data=json.dumps({"jsonrpc": "2.0", "method": "call", "params": params or {}}),
                            headers={"Content-Type": "application/json"})
        return res.json()

    def _code(self):
        return hotp(base64.b32decode(self.SECRET), int(time.time() / 30))

    def setUp(self):
        super().setUp()
        self.user = new_test_user(self.env, login="karim", password="karim-pass-2026", groups="base.group_user")
        self.user.totp_secret = self.SECRET

    def _password_step(self):
        auth = self._call("/web/session/authenticate", {"db": self.env.cr.dbname, "login": "karim", "password": "karim-pass-2026"})
        self.assertIsNone(auth["result"]["uid"])  # second factor still needed

    def test_token_refused_before_second_factor(self):
        self._password_step()
        self.assertIn("error", self._call("/algharb/auth/token"))

    def test_wrong_code_refused(self):
        self._password_step()
        self.assertEqual(self._call("/algharb/auth/totp", {"code": "000000" if self._code() else "111111"})["result"],
                         {"ok": False, "error": "invalid"})
        self.assertIn("error", self._call("/algharb/auth/token"))

    def test_right_code_then_token(self):
        self._password_step()
        self.assertEqual(self._call("/algharb/auth/totp", {"code": f"{self._code():06d}"})["result"], {"ok": True})
        token = self._call("/algharb/auth/token")["result"]
        self.assertEqual(token["uid"], self.user.id)

    def test_totp_without_pending_login(self):
        self.assertEqual(self._call("/algharb/auth/totp", {"code": "123456"})["result"],
                         {"ok": False, "error": "no_pending_login"})
