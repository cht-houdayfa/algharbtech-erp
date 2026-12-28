from datetime import date
from unittest.mock import patch

import odoo
from odoo.exceptions import AccessError
from odoo.service import db as db_service
from odoo.tests import TransactionCase, new_test_user, tagged

from ..models.saas_tenant import SaasTenant, SignupError

SIGNUP = {"company": "Souk Pro SARL", "ice": "001525487000032", "contact": "Karim Alaoui",
          "email": "Karim@SoukPro.ma", "password": "Souk-Pro-2026", "slug": "souk-pro-test", "plan": "business"}


@tagged("post_install", "-at_install")
class TestTenant(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        company = cls.env.company
        company.partner_id.write({"ma_ice": "002233445000067", "ma_if": "12345678"})
        cls.signup_user = new_test_user(cls.env, "signup_bot", groups="algharb_saas_ma.group_saas_signup")
        cls.Tenant = cls.env["algharb.saas.tenant"]

    def _signup(self, **kw):
        with patch.object(SaasTenant, "_provision", autospec=True) as provision, \
                patch.object(SaasTenant, "_sync_tenant", autospec=True):
            result = self.Tenant.with_user(self.signup_user).algharb_signup(**dict(SIGNUP, **kw))
        return result, provision

    def test_signup(self):
        result, provision = self._signup()
        self.assertEqual(result["db"], "souk-pro-test")
        self.assertEqual(result["login"], "karim@soukpro.ma")
        tenant = self.Tenant.search([("slug", "=", "souk-pro-test")])
        self.assertEqual((tenant.state, tenant.plan_id.code, tenant.partner_id.ma_ice), ("trial", "business", "001525487000032"))
        data = provision.call_args.args[1]
        self.assertEqual(data["password"], "Souk-Pro-2026")
        self.assertNotIn("Souk-Pro-2026", str(tenant.read()))
        self.assertFalse(self.Tenant.with_user(self.signup_user).algharb_check_slug("souk-pro-test")["ok"])

    def test_signup_refusals(self):
        with self.assertRaisesRegex(SignupError, "ice"):
            self._signup(ice="123")
        with self.assertRaisesRegex(SignupError, "slug_reserved"):
            self._signup(slug="admin")
        self._signup()
        with self.assertRaisesRegex(SignupError, "slug_taken"):
            self._signup(ice="001525487000099")
        nobody = new_test_user(self.env, "nobody_saas")
        with self.assertRaises(AccessError):
            self.Tenant.with_user(nobody).algharb_signup(**SIGNUP)

    def test_options_are_invoiced_and_told_to_the_company(self):
        self._signup()
        tenant = self.Tenant.search([("slug", "=", "souk-pro-test")])
        devices = self.env.ref("algharb_saas_ma.addon_att_devices")
        phone = self.env.ref("algharb_saas_ma.addon_att_mobile")
        phone.price = 15
        with patch.object(SaasTenant, "_sync_tenant", autospec=True) as sync:
            tenant.addon_ids = devices | phone
            self.assertTrue(sync.called)
        params = self.env["ir.config_parameter"]
        tenant._write_tenant_params(self.env)
        self.assertEqual(params.get_param("algharb_saas.addons"), "att_devices,att_mobile")
        with patch.object(SaasTenant, "_algharb_enrolled", autospec=True, return_value=4):
            invoice = tenant._create_invoice(date(2027, 1, 1))
        # The plan, and four enrolled phones; the devices option is free, so it has no line.
        self.assertEqual(invoice.invoice_line_ids.mapped("quantity"), [1, 4])
        self.assertEqual(invoice.amount_untaxed, 950)

    def test_public_plans(self):
        plans = self.env["algharb.saas.plan"].with_user(self.signup_user).algharb_public_plans()
        self.assertEqual([p["code"] for p in plans], ["starter", "business", "enterprise"])
        self.assertTrue(plans[0]["features"])

    def test_billing_cycle(self):
        self._signup()
        tenant = self.Tenant.search([("slug", "=", "souk-pro-test")])
        tenant.with_context(algharb_no_sync=True).trial_end = date(2026, 12, 1)
        with patch.object(SaasTenant, "_sync_tenant", autospec=True) as sync:
            self.Tenant._cron_billing(today=date(2026, 12, 2))
            self.assertEqual(tenant.state, "active")
            [invoice] = tenant.invoice_ids
            self.assertEqual(invoice.state, "posted")
            self.assertEqual(invoice.amount_untaxed, 890)
            self.assertEqual(invoice.amount_total, 1068)
            self.assertEqual(tenant.next_invoice_date, date(2027, 1, 2))
            # Unpaid past the 15 days' grace (due 17/12): suspended, then reactivated once paid.
            self.Tenant._cron_billing(today=date(2027, 1, 3))
            self.assertEqual((tenant.state, tenant.suspension), ("suspended", "unpaid"))
            self.assertEqual(len(tenant.invoice_ids), 2)
            for move in tenant.invoice_ids:
                self.env["account.payment.register"].with_context(
                    active_model="account.move", active_ids=move.ids).create({})._create_payments()
            self.Tenant._cron_billing(today=date(2027, 1, 4))
            self.assertEqual(tenant.state, "active")
            self.assertTrue(sync.called)
        # A suspension by hand is not lifted by the daily job.
        with patch.object(SaasTenant, "_sync_tenant", autospec=True):
            tenant.action_suspend()
            self.Tenant._cron_billing(today=date(2027, 1, 5))
        self.assertEqual(tenant.state, "suspended")


@tagged("post_install", "-at_install", "algharb_saas_provision")
class TestProvision(TransactionCase):
    """Copies the real template database (skipped when it is not built)."""

    def test_provision_and_sync(self):
        template = self.env["ir.config_parameter"].sudo().get_param("algharb_saas.template_db")
        if not db_service.exp_db_exist(template):
            self.skipTest("template database not built")
        slug = "algharb-provision-test"
        SaasTenant._drop_database(slug)
        partner = self.env["res.partner"].create({"name": "Provision Test", "is_company": True})
        tenant = self.env["algharb.saas.tenant"].create({
            "name": "Provision Test SARL", "slug": slug, "partner_id": partner.id,
            "plan_id": self.env.ref("algharb_saas_ma.plan_starter").id, "trial_end": date(2026, 12, 21),
            "email": "owner@provision.ma",
        })
        try:
            tenant._provision({"company": "Provision Test SARL", "ice": "001525487000111", "contact": "Owner",
                               "email": "owner@provision.ma", "password": "Provision-2026", "phone": "",
                               "city": "Tanger", "lang": "ar_001"})
            registry = odoo.modules.registry.Registry(slug)
            with registry.cursor() as cr:
                env = odoo.api.Environment(cr, odoo.SUPERUSER_ID, {})
                self.assertEqual(env.company.name, "Provision Test SARL")
                self.assertEqual(env.company.partner_id.ma_ice, "001525487000111")
                self.assertEqual(env.ref("base.user_admin").login, "owner@provision.ma")
                self.assertEqual(env["ir.config_parameter"].get_param("algharb_saas.max_users"), "3")
                self.assertEqual(env["ir.config_parameter"].get_param("algharb_saas.state"), "trial")
                self.assertEqual(env.company.chart_template, "ma")
            tenant.action_suspend()
            with registry.cursor() as cr:
                env = odoo.api.Environment(cr, odoo.SUPERUSER_ID, {})
                self.assertEqual(env["ir.config_parameter"].get_param("algharb_saas.state"), "suspended")
        finally:
            SaasTenant._drop_database(slug)
