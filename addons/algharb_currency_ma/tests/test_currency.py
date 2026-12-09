from datetime import datetime
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon

from ..lib.bam import KeyRefused
from ..models.res_currency import ResCurrency

PAYLOAD = [
    {"date": "2026-12-09T12:30:00", "libDevise": "EUR", "moyen": 10.7542, "uniteDevise": 1},
    {"date": "2026-12-09T12:30:00", "libDevise": "JPY", "moyen": 6.0215, "uniteDevise": 100},
]


@tagged("post_install", "-at_install")
class TestCurrency(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        cls.Currency = cls.env["res.currency"].with_company(cls.company)
        cls.eur = cls.env.ref("base.EUR")
        cls.eur.active = True
        cls.env["res.currency.rate"].search([("currency_id", "=", cls.eur.id)]).unlink()
        cls.today = fields.Date.context_today(cls.env["res.users"])
        cls.customer = cls.env["res.partner"].create({"name": "Client Lyon", "is_company": True, "country_id": cls.env.ref("base.fr").id})

    def test_manual_rate_and_invoice(self):
        self.assertEqual(self.company.currency_id.name, "MAD")
        row = self.Currency.algharb_fx_set_rate("eur", False, "10,75")
        self.assertEqual((row["rate"], row["source"], row["date"]), (10.75, "manual", fields.Date.to_string(self.today)))
        overview = self.Currency.algharb_fx_overview()
        eur = next(c for c in overview["currencies"] if c["code"] == "EUR")
        self.assertEqual(eur["rate"], 10.75)
        self.assertTrue(overview["can_manage"])
        self.assertFalse(overview["api_configured"])
        move = self.init_invoice("out_invoice", partner=self.customer, invoice_date=self.today, amounts=[1000], currency=self.eur)
        move.action_post()
        self.assertAlmostEqual(abs(move.amount_total_signed), move.amount_total * 10.75, places=2)
        with self.assertRaises(UserError):
            self.Currency.algharb_fx_activate("EUR", False)  # an open invoice is in euros
        for bad in ("0", "abc", "-1"):
            with self.assertRaises(UserError):
                self.Currency.algharb_fx_set_rate("EUR", False, bad)

    def test_fetch_from_bank(self):
        with self.assertRaises(UserError):
            self.Currency.algharb_fx_fetch()  # no key yet
        self.assertTrue(self.Currency.algharb_fx_settings(api_key="secret-key")["api_configured"])
        with self.assertRaises(UserError):
            self.Currency.algharb_fx_settings(url="http://insecure.example")
        with patch.object(ResCurrency, "_algharb_download", return_value=PAYLOAD) as download:
            status = self.Currency.algharb_fx_fetch()
        self.assertEqual(download.call_args.args[0], "secret-key")
        self.assertTrue(status["ok"])
        self.assertEqual(status["updated"], 1)  # JPY is not active
        rate = self.env["res.currency.rate"].search([("currency_id", "=", self.eur.id)])
        self.assertEqual((rate.algharb_source, rate.company_id), ("bam", self.company.root_id))
        self.assertAlmostEqual(rate.rate, 1 / 10.7542, places=9)
        history = self.Currency.algharb_fx_history("EUR")
        self.assertEqual([h["rate"] for h in history["history"]], [10.7542])
        # The key is never read back.
        self.assertNotIn("secret-key", str(self.Currency.algharb_fx_overview()))

    def test_bank_refuses_key(self):
        self.Currency.algharb_fx_settings(api_key="bad")
        with patch.object(ResCurrency, "_algharb_download", side_effect=KeyRefused("refused")):
            status = self.Currency.algharb_fx_fetch()
        self.assertFalse(status["ok"])
        self.assertEqual(status["reason"], "refused")
        self.assertEqual(self.Currency.algharb_fx_overview()["last_fetch"]["ok"], False)

    def test_daily_run(self):
        Currency = self.env["res.currency"]
        with patch.object(ResCurrency, "_algharb_download", return_value=PAYLOAD) as download:
            Currency._algharb_cron_fetch_rates()
            download.assert_not_called()  # no key: nothing to do
            Currency.sudo().algharb_fx_settings(api_key="k")
            with patch.object(ResCurrency, "_algharb_local_now", return_value=datetime(2026, 12, 12, 13, 15)):
                Currency._algharb_cron_fetch_rates()  # Saturday
            download.assert_not_called()
            with patch.object(ResCurrency, "_algharb_local_now", return_value=datetime(2026, 12, 9, 13, 15)):
                Currency._algharb_cron_fetch_rates()
            self.assertTrue(download.called)
        self.assertTrue(self.env["res.currency.rate"].search([("currency_id", "=", self.eur.id), ("algharb_source", "=", "bam")]))

    def test_rights(self):
        clerk = self.env["res.users"].create({
            "name": "Clerk", "login": "fx-clerk", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_invoice").id])],
        })
        Currency = self.env["res.currency"].with_user(clerk).with_company(self.company)
        self.assertFalse(Currency.algharb_fx_overview()["can_manage"])
        for call in (lambda: Currency.algharb_fx_set_rate("EUR", False, "10"), lambda: Currency.algharb_fx_fetch(),
                     lambda: Currency.algharb_fx_settings(api_key="x"), lambda: Currency.algharb_fx_activate("USD")):
            with self.assertRaises(AccessError):
                call()

    def _eur_invoice(self):
        self.Currency.algharb_fx_set_rate("EUR", False, "10.75")
        invoice = self.init_invoice("out_invoice", partner=self.customer, amounts=[740], currency=self.eur, taxes=self.env["account.tax"],
                                    invoice_date=self.today, post=True)
        self.assertEqual(invoice.amount_total_signed, 7955)
        return invoice

    def _lines_on(self, account):
        return self.env["account.move.line"].search([("account_id", "=", account.id), ("company_id", "=", self.company.id)])

    def test_paid_in_dirhams_with_exchange_loss(self):
        invoice = self._eur_invoice()
        state = invoice.algharb_register_payment(7900, "MAD", fields.Date.to_string(self.today))
        self.assertIn(state, ("paid", "in_payment"))
        loss = self._lines_on(self.company.expense_currency_exchange_account_id)
        self.assertAlmostEqual(sum(loss.mapped("balance")), 55)

    def test_paid_in_dirhams_with_exchange_gain(self):
        invoice = self._eur_invoice()
        invoice.algharb_register_payment(8000, "MAD")
        gain = self._lines_on(self.company.income_currency_exchange_account_id)
        self.assertAlmostEqual(sum(gain.mapped("balance")), -45)

    def test_paid_in_dirhams_kept_open(self):
        invoice = self._eur_invoice()
        self.assertEqual(invoice.algharb_register_payment(7900, "MAD", settle=False), "partial")

    def test_paid_in_euros(self):
        invoice = self._eur_invoice()
        self.assertIn(invoice.algharb_register_payment(740), ("paid", "in_payment"))
        with self.assertRaises(UserError):
            invoice.algharb_register_payment(0)
