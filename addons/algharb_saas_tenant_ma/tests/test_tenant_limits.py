from odoo.exceptions import AccessDenied, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestTenantLimits(TransactionCase):
    def _set(self, **params):
        for key, value in params.items():
            self.env["ir.config_parameter"].sudo().set_param(f"algharb_saas.{key}", value)

    def test_no_subscription_changes_nothing(self):
        self._set(state="", max_users="")
        new_test_user(self.env, "free_user", password="Free-user-2026")
        self.env["res.users"].with_user(self.env.ref("base.user_admin")).search([], limit=1)

    def test_user_limit(self):
        count = self.env["res.users"].search_count([("share", "=", False), ("id", "!=", self.env.ref("base.user_root").id)])
        self._set(state="trial", max_users=str(count + 1))
        user = new_test_user(self.env, "within_limit")
        with self.assertRaises(UserError):
            new_test_user(self.env, "over_limit")
        # Deactivating one frees a seat; reactivating it beyond the limit is refused.
        user.active = False
        other = new_test_user(self.env, "takes_the_seat")
        with self.assertRaises(UserError):
            user.active = True
        self.assertTrue(other.active)

    def test_suspended_cannot_log_in(self):
        user = new_test_user(self.env, "souk_user", password="Souk-user-2026")
        self._set(state="active", max_users="")
        user.with_user(user)._check_credentials({"type": "password", "password": "Souk-user-2026"}, {"interactive": True})
        self._set(state="suspended")
        with self.assertRaises(AccessDenied):
            user.with_user(user)._check_credentials({"type": "password", "password": "Souk-user-2026"}, {"interactive": True})

    def test_subscription_info(self):
        self._set(state="trial", max_users="10")
        user = new_test_user(self.env, "plain_user")
        info = self.env["res.users"].with_user(user).algharb_subscription_info()
        self.assertEqual((info["state"], info["maxUsers"], info["admin"]), ("trial", 10, False))
        self.assertGreaterEqual(info["users"], 2)
        self.assertTrue(self.env["res.users"].with_user(self.env.ref("base.user_admin")).algharb_subscription_info()["admin"])
