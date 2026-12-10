from datetime import date
from unittest.mock import patch

from odoo.tests import HttpCase, TransactionCase, new_test_user, tagged

from odoo.addons.algharb_saas_ma.models.saas_tenant import SaasTenant, SignupError

from odoo.addons.algharb_cmi_ma.lib import ma_cmi

KEY = "TEST|store\\key"
SIGNUP = {"company": "Souk Pro SARL", "ice": "001525487000032", "contact": "Karim Alaoui",
          "email": "karim@soukpro.ma", "password": "Souk-Pro-2026", "slug": "souk-cmi-test", "plan": "business"}


class CmiSetup:
    @classmethod
    def _setup_cmi(cls):
        env = cls.env
        env.company.partner_id.write({"ma_ice": "002233445000067", "ma_if": "12345678"})
        params = env["ir.config_parameter"].sudo()
        params.set_param("algharb_cmi.client_id", "600000000")
        params.set_param("algharb_cmi.store_key", KEY)
        params.set_param("algharb_cmi.callback_url", "https://control.algharb.ma/algharb/cmi/callback")
        params.set_param("algharb_saas.public_url", "https://algharb.ma")
        cls.bot = new_test_user(env, "signup_bot_cmi", groups="algharb_saas_ma.group_saas_signup")
        cls.Tenant = env["algharb.saas.tenant"]
        with patch.object(SaasTenant, "_provision", autospec=True), patch.object(SaasTenant, "_sync_tenant", autospec=True):
            cls.Tenant.with_user(cls.bot).algharb_signup(**SIGNUP)
            cls.tenant = cls.Tenant.search([("slug", "=", SIGNUP["slug"])])
            cls.tenant.with_context(algharb_no_sync=True).trial_end = date(2026, 12, 1)
            cls.Tenant._cron_billing(today=date(2026, 12, 2))
        cls.invoice = cls.tenant.invoice_ids
        cls.invoice._portal_ensure_token()

    def _start(self):
        return self.Tenant.with_user(self.bot).algharb_card_payment(
            self.invoice.id, self.invoice.access_token, "fr",
            "https://algharb.ma/fr/pay/1/return?r=ok", "https://algharb.ma/fr/pay/1/return?r=fail")

    @staticmethod
    def _callback(fields, **changes):
        """What CMI posts back: the request fields plus its result, signed with the store key."""
        params = {k: v for k, v in fields.items() if k != "HASH"}
        params.update({"ProcReturnCode": "00", "Response": "Approved", "TransId": "26342ABC",
                       "MaskedPan": "400000***0010", "mdStatus": "1"}, **changes)
        params["HASH"] = ma_cmi.sign(params, KEY)
        return params


@tagged("post_install", "-at_install")
class TestCmi(CmiSetup, TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._setup_cmi()

    def test_invoice_mail_and_lookup(self):
        mail = self.env["mail.mail"].search([("email_to", "=", "karim@soukpro.ma")], limit=1)
        self.assertIn(f"https://algharb.ma/fr/pay/{self.invoice.id}?token=", mail.body_html)
        summary = self.Tenant.with_user(self.bot).algharb_invoice_lookup(self.invoice.id, self.invoice.access_token)
        self.assertEqual((summary["total"], summary["paid"], summary["card"]), (1068, False, True))
        with self.assertRaisesRegex(SignupError, "not_found"):
            self.Tenant.with_user(self.bot).algharb_invoice_lookup(self.invoice.id, "wrong")

    def test_start_payment(self):
        form = self._start()
        self.assertEqual(form["url"], ma_cmi.TEST_GATEWAY)
        fields = form["fields"]
        self.assertEqual((fields["amount"], fields["currency"], fields["clientid"]), ("1068.00", "504", "600000000"))
        self.assertEqual(fields["HASH"], ma_cmi.sign(fields, KEY))
        self.assertNotIn(KEY, str(form))
        tx = self.env["algharb.cmi.transaction"].search([("name", "=", fields["oid"])])
        self.assertEqual((tx.state, tx.amount, tx.tenant_id), ("pending", 1068, self.tenant))
        with self.assertRaisesRegex(SignupError, "bad_return"):
            self.Tenant.with_user(self.bot).algharb_card_payment(
                self.invoice.id, self.invoice.access_token, "fr", "https://evil.example/ok", "https://algharb.ma/x")

    def test_approved_payment_reactivates(self):
        with patch.object(SaasTenant, "_sync_tenant", autospec=True):
            self.tenant.action_suspend("unpaid")
            fields = self._start()["fields"]
            Tx = self.env["algharb.cmi.transaction"]
            self.assertEqual(Tx._handle_callback(self._callback(fields)), "ACTION=POSTAUTH")
        tx = Tx.search([("name", "=", fields["oid"])])
        self.assertEqual((tx.state, tx.cmi_trans_id, tx.card_pan), ("done", "26342ABC", "400000***0010"))
        self.assertIn(self.invoice.payment_state, ("paid", "in_payment"))
        self.assertEqual(tx.payment_id.journal_id.code, "CMI")
        self.assertEqual(self.tenant.state, "active")
        # The same result delivered again records nothing more.
        self.assertEqual(Tx._handle_callback(self._callback(fields)), "ACTION=POSTAUTH")
        self.assertEqual(len(self.invoice.matched_payment_ids | tx.payment_id), 1)

    def test_refusals(self):
        Tx = self.env["algharb.cmi.transaction"]
        fields = self._start()["fields"]
        forged = self._callback(fields)
        forged["amount"] = "1.00"  # changed after signing
        self.assertEqual(Tx._handle_callback(forged), "FAILURE")
        self.assertEqual(Tx._handle_callback(self._callback(fields, amount="1.00")), "FAILURE")
        self.assertEqual(Tx._handle_callback(self._callback(fields, oid="NOPE")), "FAILURE")
        self.assertEqual(Tx._handle_callback(self._callback(fields, ProcReturnCode="05", Response="Declined")), "APPROVED")
        self.assertEqual(Tx.search([("name", "=", fields["oid"])]).state, "declined")
        self.assertEqual(self.invoice.payment_state, "not_paid")

    def test_tenant_invoices_and_pay_link(self):
        data = self.Tenant.with_user(self.bot).algharb_tenant_invoices(SIGNUP["slug"])
        [line] = data["invoices"]
        self.assertTrue(line["payPath"].startswith(f"pay/{self.invoice.id}?token="))
        sent = self.Tenant.with_user(self.bot).algharb_send_pay_link(SIGNUP["slug"])
        self.assertEqual(sent, {"sent": True, "email": "k***@soukpro.ma"})
        self.assertEqual(self.Tenant.with_user(self.bot).algharb_send_pay_link("nobody-here")["sent"], False)


@tagged("post_install", "-at_install")
class TestCmiRoute(CmiSetup, HttpCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._setup_cmi()

    def test_callback_route(self):
        fields = self._start()["fields"]
        res = self.url_open("/algharb/cmi/callback", data=self._callback(fields))
        self.assertEqual(res.text, "ACTION=POSTAUTH")
        res = self.url_open("/algharb/cmi/callback", data={"oid": fields["oid"], "HASH": "x"})
        self.assertEqual(res.text, "FAILURE")
