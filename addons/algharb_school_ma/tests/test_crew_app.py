import json
from datetime import datetime, timedelta

from odoo.tests import HttpCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestCrewAppKey(HttpCase):
    """The crew app on a driver's phone stays signed in for weeks; nobody else gets such a key."""

    def _token(self, login, password, app):
        self.authenticate(login, password)
        res = self.url_open("/algharb/auth/token", data=json.dumps(
            {"jsonrpc": "2.0", "method": "call", "params": {"app": app}}), headers={"Content-Type": "application/json"})
        self.logout()
        return res.json()["result"]

    def test_crew_app_key(self):
        S = self.env["algharb.student"]
        self.env.user.group_ids = [(4, self.env.ref("algharb_school_ma.group_school_manager").id)]
        bus = S.algharb_school_bus_save({"name": "Bus K", "seats": 20})
        crew = S.algharb_school_crew_save({"name": "Hamid", "role": "driver", "phone": "0661 99 88 77", "bus_id": bus["id"]})
        invited = S.algharb_school_crew_invite(crew["id"], "fr", "https://ecole.example.ma")
        self.assertTrue(invited["crew"]["invite"]["expires"])
        self.assertIsNone(S.algharb_school_crew_invite_cancel(crew["id"])["invite"])
        user = self.env["res.users"].search([("login", "=", "0661998877")])
        user.password = "Hamid-pass-2026"
        staff = new_test_user(self.env, login="staffk", password="staffk-pass-2026", groups="base.group_user")

        token = self._token("0661998877", "Hamid-pass-2026", True)
        self.assertEqual(token["area"], "crew")
        self.assertGreater(datetime.fromisoformat(token["expires"]), datetime.now() + timedelta(days=29))
        key = self.env["res.users.apikeys"].sudo().browse(token["key_id"])
        self.assertEqual(key.user_id, user)
        self.assertIn(" app ", key.name)
        bearer = {"Authorization": f"Bearer {token['key']}", "Content-Type": "application/json"}
        info = self.url_open("/json/2/algharb.school.crew.app/algharb_crew_info", data="{}", headers=bearer)
        self.assertEqual(info.json()["bus"]["name"], "Bus K")
        # The school signs the crew member out of every device: the app's key goes too.
        S.algharb_school_crew_sign_out(crew["id"])
        again = self.url_open("/json/2/algharb.school.crew.app/algharb_crew_info", data="{}", headers=bearer)
        self.assertEqual(again.status_code, 401)

        self.assertLess(datetime.fromisoformat(self._token("0661998877", "Hamid-pass-2026", False)["expires"]),
                        datetime.now() + timedelta(days=1))
        self.assertLess(datetime.fromisoformat(self._token("staffk", "staffk-pass-2026", True)["expires"]),
                        datetime.now() + timedelta(days=1))
