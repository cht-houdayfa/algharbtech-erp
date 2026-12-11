import json
from unittest.mock import patch

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPush(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.user = cls.env["res.users"].create({
            "name": "Push User", "login": "push.user@example.ma", "group_ids": [(4, cls.env.ref("base.group_user").id)]})
        cls.other = cls.env["res.users"].create({
            "name": "Other User", "login": "other.user@example.ma", "group_ids": [(4, cls.env.ref("base.group_user").id)]})
        cls.keys = {"p256dh": "BPkey", "auth": "authkey"}

    def _subscribe(self, user, endpoint="https://push.example.com/a"):
        return self.env["res.users"].with_user(user).algharb_push_subscribe(endpoint, self.keys, None)

    def test_subscribe_and_send(self):
        info = self.env["res.users"].with_user(self.user).algharb_push_key()
        self.assertTrue(info["key"])
        self.assertEqual(info["devices"], 0)
        self._subscribe(self.user)
        device = self.env["mail.push.device"].search([("endpoint", "=", "https://push.example.com/a")])
        self.assertTrue(device.algharb_app)
        self.assertEqual(device.algharb_user_id, self.user)
        self.user.lang = "en_US"
        with patch.object(type(self.env["ir.cron"]), "_trigger") as trigger:
            res = self.env["res.users"].with_user(self.user).algharb_push_test()
        self.assertEqual(res["sent"], 1)
        trigger.assert_called()
        push = self.env["mail.push"].search([("mail_push_device_id", "=", device.id)])
        payload = json.loads(push.payload)
        self.assertEqual(payload["url"], "/en/")
        self.assertEqual(payload["dir"], "ltr")
        self.assertTrue(payload["title"])

    def test_same_browser_changes_hands(self):
        self._subscribe(self.user)
        self._subscribe(self.other)
        devices = self.env["mail.push.device"].search([("endpoint", "=", "https://push.example.com/a")])
        self.assertEqual(len(devices), 1)
        self.assertEqual(devices.algharb_user_id, self.other)
        # The first user can no longer remove it, the second can.
        self.env["res.users"].with_user(self.user).algharb_push_unsubscribe("https://push.example.com/a")
        self.assertTrue(devices.exists())
        self.env["res.users"].with_user(self.other).algharb_push_unsubscribe("https://push.example.com/a")
        self.assertFalse(devices.exists())

    def test_invalid_subscription(self):
        Users = self.env["res.users"].with_user(self.user)
        with self.assertRaises(UserError):
            Users.algharb_push_subscribe("http://insecure.example.com/x", self.keys)
        with self.assertRaises(UserError):
            Users.algharb_push_subscribe("https://push.example.com/b", {"auth": "x"})
        with self.assertRaises(UserError):
            Users.algharb_push_test()  # no device yet

    def test_once_per_key_and_language(self):
        self._subscribe(self.user)
        self._subscribe(self.other, "https://push.example.com/o")
        self.user.lang = "en_US"
        Push = self.env["algharb.push"]
        with patch.object(type(self.env["ir.cron"]), "_trigger"):
            sent = Push._send(self.user | self.other, lambda env: ("T", "B"), "/parent/services", key="bus:1:2")
            again = Push._send(self.user | self.other, lambda env: ("T", "B"), "/parent/services", key="bus:1:2")
        self.assertEqual(sent, 2)
        self.assertEqual(again, 0)
        urls = {json.loads(p.payload)["url"] for p in self.env["mail.push"].search([])}
        self.assertIn("/en/parent/services", urls)

    def test_inactive_user_not_notified(self):
        self._subscribe(self.user)
        self.user.active = False
        with patch.object(type(self.env["ir.cron"]), "_trigger"):
            self.assertEqual(self.env["algharb.push"]._send(self.user, lambda env: ("T", "B"), "/"), 0)

    def test_chat_notifications_skip_app_devices(self):
        self._subscribe(self.user)
        self.env["mail.push.device"].sudo().create({
            "endpoint": "https://push.example.com/odoo", "keys": json.dumps(self.keys),
            "partner_id": self.user.partner_id.id})
        devices, _priv, _pub = self.env["res.partner"]._web_push_get_partners_parameters(self.user.partner_id.ids)
        self.assertEqual(devices.mapped("endpoint"), ["https://push.example.com/odoo"])

    def test_device_limit(self):
        for i in range(12):
            self._subscribe(self.user, f"https://push.example.com/d{i}")
        self.assertEqual(self.env["mail.push.device"].search_count([("algharb_user_id", "=", self.user.id)]), 10)
