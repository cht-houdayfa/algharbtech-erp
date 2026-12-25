from datetime import timedelta

from odoo import fields
from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestCollection(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        cls.today = fields.Date.context_today(cls.env["res.users"])
        cls.customer = cls.env["res.partner"].create({
            "name": "Client Atlas", "is_company": True, "lang": "en_US", "ma_ice": "002345678000012", "email": "compta@client-atlas.ma",
        })

        def invoice(days_ago, amount):
            move = cls.init_invoice("out_invoice", partner=cls.customer, invoice_date=cls.today - timedelta(days=days_ago), amounts=[amount])
            move.write({"invoice_payment_term_id": False})
            move.invoice_date_due = move.invoice_date
            move.action_post()
            return move

        cls.old = invoice(40, 1000)
        cls.recent = invoice(10, 500)
        cls.not_due = cls.init_invoice("out_invoice", partner=cls.customer, invoice_date=cls.today, amounts=[300])
        cls.not_due.write({"invoice_payment_term_id": False})
        cls.not_due.invoice_date_due = cls.today + timedelta(days=30)
        cls.not_due.action_post()
        cls.Partner = cls.env["res.partner"].with_company(cls.company)

    def test_overview_and_reminder(self):
        data = self.Partner.algharb_collection_overview()
        row = next(c for c in data["customers"] if c["id"] == self.customer.id)
        overdue = abs(self.old.amount_residual_signed) + abs(self.recent.amount_residual_signed)
        self.assertAlmostEqual(row["overdue"], overdue)
        self.assertAlmostEqual(row["total"], overdue + abs(self.not_due.amount_residual_signed))
        self.assertAlmostEqual(row["buckets"]["d31_60"], abs(self.old.amount_residual_signed))
        self.assertEqual((row["oldest_days"], row["suggested_level"], row["invoices"]), (40, 1, 3))
        self.assertEqual(data["level_days"], [7, 30, 60])
        self.assertTrue(data["can_send"])

        partner = self.Partner.browse(self.customer.id)
        with self.assertRaises(UserError):
            partner.algharb_collection_send(4)
        reminder = self.env["algharb.collection.reminder"].browse(partner.algharb_collection_send(1))
        self.assertEqual(reminder.move_ids, self.old | self.recent)
        self.assertIn(self.old.name, reminder.mail_id.body_html)
        self.assertIn("Payment reminder", reminder.mail_id.subject)
        self.assertEqual(reminder.mail_id.recipient_ids, self.customer)
        self.assertEqual((self.old.algharb_reminder_level, self.old.algharb_reminder_date), (1, self.today))
        self.assertEqual(self.not_due.algharb_reminder_level, 0)
        with self.assertRaises(UserError):
            partner.algharb_collection_send(2)  # already reminded today

        detail = partner.algharb_collection_detail()
        self.assertIsNone(detail["suggested_level"])  # one week between reminders
        self.assertEqual([r["level"] for r in detail["reminders"]], [1])
        # A week later the 40-day invoice calls for the firm reminder.
        self.old.algharb_reminder_date = self.today - timedelta(days=8)
        self.recent.algharb_reminder_date = self.today - timedelta(days=8)
        self.assertEqual(partner.algharb_collection_detail()["suggested_level"], 2)

    def test_bucket_invoices(self):
        totals = self.Partner.algharb_collection_overview()["totals"]["buckets"]
        for name, move in (("current", self.not_due), ("d1_30", self.recent), ("d31_60", self.old)):
            data = self.Partner.algharb_collection_bucket(name)
            rows = {r["id"]: r for r in data["invoices"]}
            self.assertIn(move.id, rows)
            self.assertFalse(set(rows) & set((self.not_due | self.recent | self.old).ids) - {move.id})
            self.assertEqual((rows[move.id]["customer_id"], rows[move.id]["customer"]), (self.customer.id, "Client Atlas"))
            self.assertEqual(data["count"], len(rows))
            self.assertAlmostEqual(data["total"], totals[name])  # the list adds up to the bracket clicked
        self.assertEqual(self.Partner.algharb_collection_bucket("d90_plus")["invoices"], [])
        with self.assertRaises(UserError):
            self.Partner.algharb_collection_bucket("d120")

    def test_promise(self):
        Partner = self.Partner
        with self.assertRaises(UserError):
            Partner.algharb_collection_promise(self.old.id, fields.Date.to_string(self.today - timedelta(days=1)))
        Partner.algharb_collection_promise(self.old.id, fields.Date.to_string(self.today + timedelta(days=10)), "Virement promis")
        self.assertEqual(self.old.algharb_promise_note, "Virement promis")
        rows = {r["id"]: r for r in Partner.browse(self.customer.id).algharb_collection_detail()["invoices"]}
        self.assertIsNone(rows[self.old.id]["next_level"])
        self.assertEqual(rows[self.recent.id]["next_level"], 1)
        Partner.algharb_collection_promise(self.old.id)
        self.assertFalse(self.old.algharb_promise_date)

    def test_settings_email_and_rights(self):
        result = self.Partner.algharb_collection_settings(5, 20, 45, auto=True, attach_pdf=False)
        self.assertEqual(result, {"level_days": [5, 20, 45], "auto": True, "attach_pdf": False})
        self.assertEqual(self.Partner.algharb_collection_settings(5, 20, 45)["auto"], True)  # flags kept when omitted
        with self.assertRaises(UserError):
            self.Partner.algharb_collection_settings(5, 5, 45)
        with self.assertRaises(ValidationError):
            self.company.algharb_reminder_days_1 = 0
        self.customer.email = False
        with self.assertRaises(UserError):
            self.Partner.browse(self.customer.id).algharb_collection_send(1)
        reader = self.env["res.users"].create({
            "name": "Reader", "login": "coll-reader", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_readonly").id])],
        })
        Partner = self.env["res.partner"].with_user(reader).with_company(self.company)
        self.assertFalse(Partner.algharb_collection_overview()["can_send"])
        with self.assertRaises(AccessError):
            Partner.browse(self.customer.id).algharb_collection_send(1)
        with self.assertRaises(AccessError):
            Partner.algharb_collection_settings(5, 20, 45)

    def test_reminder_in_customer_language(self):
        if not self.env["res.lang"]._lang_get("fr_FR"):
            self.skipTest("French is not loaded")
        self.customer.lang = "fr_FR"
        reminder = self.env["algharb.collection.reminder"].browse(self.Partner.browse(self.customer.id).algharb_collection_send(3))
        self.assertIn("Mise en demeure", reminder.mail_id.subject)
        self.assertIn("Montant dû", reminder.mail_id.body_html)

    def test_billing_user_sends_and_reads_history(self):
        clerk = self.env["res.users"].create({
            "name": "Clerk", "login": "coll-clerk", "email": "clerk@example.ma", "company_id": self.company.id,
            "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_invoice").id])],
        })
        partner = self.env["res.partner"].with_user(clerk).with_company(self.company).browse(self.customer.id)
        partner.algharb_collection_send(1)
        history = partner.algharb_collection_detail()["reminders"]
        self.assertEqual([(r["level"], r["state"], r["user"]) for r in history], [(1, "outgoing", "Clerk")])

    def _refund(self, amount):
        refund = self.init_invoice("out_refund", partner=self.customer, invoice_date=self.today, amounts=[amount])
        refund.action_post()
        return refund

    def test_credits_are_deducted(self):
        refund = self._refund(400)
        credit = abs(refund.amount_residual_signed)
        overdue = abs(self.old.amount_residual_signed) + abs(self.recent.amount_residual_signed)
        row = next(c for c in self.Partner.algharb_collection_overview()["customers"] if c["id"] == self.customer.id)
        self.assertAlmostEqual(row["credits"], credit)
        self.assertAlmostEqual(row["net_overdue"], overdue - credit)
        partner = self.Partner.browse(self.customer.id)
        detail = partner.algharb_collection_detail()
        self.assertEqual([(c["name"], c["kind"]) for c in detail["credit_lines"]], [(refund.name, "refund")])
        self.assertEqual(detail["suggested_level"], 1)
        reminder = self.env["algharb.collection.reminder"].browse(partner.algharb_collection_send(1))
        self.assertAlmostEqual(reminder.amount, overdue - credit)
        self.assertAlmostEqual(reminder.credits, credit)
        self.assertIn(refund.name, reminder.mail_id.body_html)
        self.assertIn("Net amount to pay", reminder.mail_id.body_html)
        symbol = self.company.currency_id.symbol
        self.assertNotIn(f"{symbol} {symbol}", reminder.mail_id.body_html)

    def test_credits_covering_everything_block_the_reminder(self):
        self._refund(5000)
        self.assertIsNone(self.Partner.browse(self.customer.id).algharb_collection_detail()["suggested_level"])
        with self.assertRaises(UserError):
            self.Partner.browse(self.customer.id).algharb_collection_send(1)

    def test_invoice_pdfs_attached(self):
        reminder = self.env["algharb.collection.reminder"].browse(self.Partner.browse(self.customer.id).algharb_collection_send(1))
        self.assertEqual(reminder.pdf_count, 2)
        self.assertEqual(len(reminder.mail_id.attachment_ids), 2)
        self.assertIn("attached", reminder.mail_id.body_html)
        self.company.algharb_reminder_attach_pdf = False
        self.old.algharb_reminder_date = self.recent.algharb_reminder_date = self.today - timedelta(days=8)
        reminder = self.env["algharb.collection.reminder"].browse(self.Partner.browse(self.customer.id).algharb_collection_send(2))
        self.assertEqual((reminder.pdf_count, len(reminder.mail_id.attachment_ids)), (0, 0))

    def test_daily_run(self):
        Reminder = self.env["algharb.collection.reminder"]
        self.env["res.partner"]._algharb_cron_send_reminders()
        self.assertFalse(Reminder.search([("partner_id", "=", self.customer.id)]))  # off by default
        self.company.write({"algharb_reminder_auto": True, "email": "compta@societe.ma"})
        silent = self.env["res.partner"].create({"name": "Client sans email", "is_company": True, "ma_ice": "003456789000023"})
        move = self.init_invoice("out_invoice", partner=silent, invoice_date=self.today - timedelta(days=20), amounts=[200])
        move.write({"invoice_payment_term_id": False})
        move.invoice_date_due = move.invoice_date
        move.action_post()
        self.env["res.partner"]._algharb_cron_send_reminders()
        reminder = Reminder.search([("partner_id", "=", self.customer.id)])
        self.assertEqual((len(reminder), reminder.auto, reminder.level), (1, True, "1"))
        self.assertIn("compta@societe.ma", reminder.mail_id.email_from)
        self.assertIn(self.company.name, reminder.mail_id.body_html)
        self.assertIn("Accounts Receivable", reminder.mail_id.body_html)  # signed by the department, not OdooBot
        self.assertFalse(Reminder.search([("partner_id", "=", silent.id)]))
        self.assertEqual(self.Partner.with_company(self.company)._algharb_auto_send(), (0, 1))  # already reminded today
        self.assertIn("Automatic payment reminder", self.old.message_ids[0].body)
