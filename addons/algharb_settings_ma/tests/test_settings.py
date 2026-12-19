import base64
import io
from urllib.parse import parse_qs, urlparse

from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase



def png():
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (4, 4), "green").save(out, "PNG")
    return out.getvalue()


@tagged("post_install", "-at_install")
class TestSettings(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env["ir.config_parameter"].sudo().set_param("algharb_saas.max_users", "")
        cls.admin = cls.env["res.users"].create({
            "name": "Admin Test", "login": "admin.settings@example.ma",
            "group_ids": [(6, 0, [cls.env.ref("base.group_user").id, cls.env.ref("base.group_system").id])],
        })
        cls.clerk = cls.env["res.users"].create({
            "name": "Clerk Test", "login": "clerk.settings@example.ma",
            "group_ids": [(6, 0, [cls.env.ref("base.group_user").id])],
        })

    def test_company_profile(self):
        Company = self.env["res.company"].with_user(self.admin)
        data = Company.algharb_save_settings({"name": "Atlas Test SARL", "city": " Rabat ", "ma_ice": "001 234 567 000 089",
                                              "ma_if": "12345678", "ma_capital": 100000, "unknown": "x"})
        self.assertEqual(data["values"]["name"], "Atlas Test SARL")
        self.assertEqual(data["values"]["city"], "Rabat")
        self.assertEqual(self.env.company.partner_id.ma_ice, "001234567000089")
        with self.assertRaises(UserError):
            Company.algharb_save_settings({"ma_ice": "12345"})
        with self.assertRaises(UserError):
            Company.algharb_save_settings({"ma_if": "12A45"})
        with self.assertRaises(UserError):
            Company.algharb_save_settings({"name": " "})
        with self.assertRaises(AccessError):
            self.env["res.company"].with_user(self.clerk).algharb_save_settings({"city": "Fès"})
        self.assertFalse(self.env["res.company"].with_user(self.clerk).algharb_settings()["can_edit"])

    def test_logo(self):
        Company = self.env["res.company"].with_user(self.admin)
        self.assertTrue(Company.algharb_set_logo(base64.b64encode(png()).decode())["has_logo"])
        self.assertEqual(Company.algharb_logo()["type"], "png")
        with self.assertRaises(UserError):
            Company.algharb_set_logo(base64.b64encode(b"GIF89a....").decode())
        self.assertFalse(Company.algharb_set_logo("")["has_logo"])

    def test_invite_and_accept(self):
        Users = self.env["res.users"].with_user(self.admin)
        result = Users.algharb_invite_user("Nadia Test", "Nadia.Test@example.ma", ["accountant", "stock"], "ar", "https://souk.algharb.ma")
        self.assertTrue(result["url"].startswith("https://souk.algharb.ma/ar/invite?token="))
        user = self.env["res.users"].browse(result["id"])
        self.assertEqual(user.login, "nadia.test@example.ma")
        listed = {u["id"]: u for u in Users.algharb_users()["users"]}
        self.assertEqual(sorted(listed[user.id]["roles"]), ["accountant", "stock"])
        self.assertTrue(listed[user.id]["pending"])
        with self.assertRaises(UserError):
            Users.algharb_invite_user("Again", "nadia.test@example.ma", ["stock"], "ar", "https://souk.algharb.ma")
        with self.assertRaises(UserError):
            Users.algharb_invite_user("Bad", "bad.example.ma", ["stock"], "ar", "https://souk.algharb.ma")
        with self.assertRaises(UserError):
            Users.algharb_invite_user("Link", "link@example.ma", ["stock"], "ar", "javascript:alert(1)")
        token = parse_qs(urlparse(result["url"]).query)["token"][0]
        self.assertTrue(listed[user.id]["invite"]["expires"])
        # A new link replaces the previous one; a link can be cancelled alone (the account stays).
        again = Users.algharb_invite_link(user.id, "ar", "https://souk.algharb.ma")["url"]
        self.assertFalse(self.env["res.partner"].sudo()._get_partner_from_token(token), "replaced by the new link")
        Users.algharb_invite_cancel(user.id)
        self.assertFalse(self.env["res.partner"].sudo()._get_partner_from_token(parse_qs(urlparse(again).query)["token"][0]))
        self.assertIsNone({u["id"]: u for u in Users.algharb_users()["users"]}[user.id]["invite"])
        self.assertTrue(user.active)
        result = Users.algharb_invite_link(user.id, "ar", "https://souk.algharb.ma")
        token = parse_qs(urlparse(result["url"]).query)["token"][0]
        partner = self.env["res.partner"].sudo()._get_partner_from_token(token)
        self.assertEqual(partner, user.partner_id)
        login, _pw = self.env["res.users"].sudo().signup({"password": "Nadia-2026!"}, token)
        self.assertEqual(login, "nadia.test@example.ma")
        self.assertFalse(self.env["res.partner"].sudo()._get_partner_from_token(token), "a token works once")
        with self.assertRaises(AccessError):
            self.env["res.users"].with_user(self.clerk).algharb_users()

    def test_roles_and_guards(self):
        Users = self.env["res.users"].with_user(self.admin)
        uid = Users.algharb_invite_user("Omar Test", "omar.test@example.ma", ["accountant"], "fr", "http://x.localhost:3100")["id"]
        user = self.env["res.users"].browse(uid)
        self.assertTrue(user.has_group("account.group_account_manager"))
        Users.algharb_set_roles(uid, ["hr"])
        user.invalidate_recordset()
        self.assertFalse(user.has_group("account.group_account_manager"))
        self.assertTrue(user.has_group("hr.group_hr_manager") or "hr" not in Users._algharb_role_groups())
        with self.assertRaises(UserError):
            Users.algharb_set_roles(self.admin.id, ["stock"])
        with self.assertRaises(UserError):
            Users.algharb_set_active(self.admin.id, False)
        Users.algharb_set_active(uid, False)
        self.assertFalse(user.active)
        Users.algharb_set_active(uid, True)
        self.assertTrue(user.active)
        self.assertTrue(Users.algharb_invite_link(uid, "fr", "http://x.localhost:3100")["url"])

    def test_school_roles(self):
        Users = self.env["res.users"].with_user(self.admin)
        if "school_director" not in Users._algharb_role_groups():
            self.skipTest("algharb_school_ma is not installed")
        uid = Users.algharb_invite_user("Leila Test", "leila.test@example.ma", ["school_director"], "ar", "http://x.localhost:3100")["id"]
        user = self.env["res.users"].browse(uid)
        self.assertTrue(user.has_group("algharb_school_ma.group_school_user"))
        rows = {r["id"]: r for r in Users.algharb_users()["users"]}
        # A director is a secretary too: only the director role is shown.
        self.assertEqual(rows[uid]["roles"], ["school_director"])
        Users.algharb_set_roles(uid, ["school_secretary"])
        user.invalidate_recordset()
        self.assertFalse(user.has_group("algharb_school_ma.group_school_manager"))
        self.assertTrue(user.has_group("algharb_school_ma.group_school_user"))
        # A teacher may keep no office role; anyone else needs one.
        with self.assertRaises(UserError):
            Users.algharb_set_roles(uid, [])
        user.sudo().write({"group_ids": [(4, self.env.ref("algharb_school_ma.group_school_teacher").id)]})
        Users.algharb_set_roles(uid, [])
        user.invalidate_recordset()
        self.assertFalse(user.has_group("algharb_school_ma.group_school_user"))
        data = Users.algharb_users()
        self.assertTrue({r["id"]: r for r in data["users"]}[uid]["teacher"])
        self.assertGreaterEqual(data["school_accounts"]["teachers"], 1)

    def test_teacher_role(self):
        Users = self.env["res.users"].with_user(self.admin)
        if Users.algharb_users()["teachers"] is None:
            self.skipTest("algharb_school_ma is not installed")
        Teacher = self.env["algharb.school.teacher"].sudo()
        known = Teacher.create({"name": "Samir Known", "company_id": self.env.company.id})
        self.assertIn(known.id, [t["id"] for t in Users.algharb_users()["teachers"]])
        # A teacher only: the account is tied to the chosen record.
        uid = Users.algharb_invite_user("Samir Known", "samir.known@example.ma", ["teacher"], "fr",
                                        "http://x.localhost:3100", known.id)["id"]
        self.assertEqual(known.user_id.id, uid)
        self.assertEqual(known.email, "samir.known@example.ma")
        self.assertTrue(self.env["res.users"].browse(uid).has_group("algharb_school_ma.group_school_teacher"))
        self.assertNotIn(known.id, [t["id"] for t in Users.algharb_users()["teachers"]])
        with self.assertRaises(UserError):  # the record already has a login
            Users.algharb_invite_user("Other", "other.t@example.ma", ["teacher"], "fr", "http://x.localhost:3100", known.id)
        # A secretary who also teaches: a new teacher record is made.
        uid = Users.algharb_invite_user("Hind New", "hind.new@example.ma", ["school_secretary", "teacher"], "fr",
                                        "http://x.localhost:3100")["id"]
        created = Teacher.search([("user_id", "=", uid)])
        self.assertEqual(created.name, "Hind New")
        self.assertTrue({r["id"]: r for r in Users.algharb_users()["users"]}[uid]["teacher"])
