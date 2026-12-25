from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestCreditNote(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_ice": "001234567000089", "ma_if": "40123456"})
        cls.customer = cls.env["res.partner"].create({"name": "Client Avoir SARL", "is_company": True,
                                                      "ma_ice": "003456789000056", "lang": "en_US"})
        cls.tax = cls.env["account.tax"].create({"name": "T20", "amount": 20})

    def _invoice(self, *amounts, date=None):
        move = self.init_invoice("out_invoice", partner=self.customer, amounts=list(amounts), taxes=self.tax,
                                 invoice_date=date or fields.Date.to_string(fields.Date.today()))
        move.action_post()
        return move

    def _pay(self, move, amount):
        self.env["account.payment.register"].with_context(active_model="account.move", active_ids=move.ids).create(
            {"amount": amount})._create_payments()

    def _credit(self, move, **kw):
        return self.env["account.move"].browse(move.algharb_credit_create(**{"reason": "Erreur", **kw})["id"])

    def test_full_credit_cancels_the_invoice(self):
        inv = self._invoice(1000, 500)
        info = inv.algharb_credit_info()
        self.assertTrue(info["can_credit"])
        self.assertEqual([(r["total"], r["left"]) for r in info["lines"]], [(1200, 1200), (600, 600)])
        for reason in ("", "  "):
            with self.assertRaises(UserError):
                inv.algharb_credit_create(reason)
        note = self._credit(inv, reason="Facture en double")
        self.assertEqual((note.move_type, note.state, note.amount_total, note.reversed_entry_id), ("out_refund", "posted", 1800, inv))
        self.assertNotIn(note.name, (False, "/", inv.name))
        self.assertEqual((inv.state, inv.payment_state, inv.amount_residual, note.amount_residual), ("posted", "reversed", 0, 0))
        info = inv.algharb_credit_info()
        self.assertFalse(info["can_credit"])
        self.assertEqual([(c["name"], c["total"], c["reason"], c["by"]) for c in info["credits"]],
                         [(note.name, 1800, "Facture en double", self.env.user.name)])
        self.assertEqual(note.algharb_credit_info()["original"]["name"], inv.name)
        with self.assertRaises(UserError):  # nothing left
            inv.algharb_credit_create("Encore")

    def test_partial_by_lines_and_amounts(self):
        inv = self._invoice(1000, 500)
        first, second = [r["id"] for r in inv.algharb_credit_info()["lines"]]
        note = self._credit(inv, lines=[{"id": first, "amount": 100}])  # with tax
        self.assertEqual((note.amount_total, round(note.amount_tax, 2), len(note.invoice_line_ids)), (100, 16.67, 1))
        self.assertEqual(inv.amount_residual, 1700)
        self.assertEqual([r["left"] for r in inv.algharb_credit_info()["lines"]], [1100, 600])
        for bad in ([{"id": first, "amount": 1100.5}], [{"id": first, "amount": 0}], [{"id": first, "amount": -5}],
                    [{"id": 0, "amount": 5}], [], [{"id": first, "amount": 700}, {"id": first, "amount": 700}]):
            with self.assertRaises(UserError):
                inv.algharb_credit_create("Trop", lines=bad)
        note = self._credit(inv, lines=[{"id": second, "amount": 600}])
        self.assertEqual((note.amount_total, note.invoice_line_ids.name), (600, inv.invoice_line_ids[1].name))
        self._credit(inv)  # the rest
        self.assertEqual((inv.amount_residual, inv.algharb_credit_info()["can_credit"]), (0, False))

    def test_credit_made_in_odoo_counts(self):
        inv = self._invoice(1000)
        other = inv._reverse_moves([{"invoice_date": fields.Date.today()}])
        other.invoice_line_ids.price_unit = 600
        other.action_post()
        self.assertEqual(inv.algharb_credit_info()["lines"][0]["left"], 480)

    def test_paid_invoice_keeps_a_credit_for_the_next_one(self):
        inv = self._invoice(1000)
        self._pay(inv, 1200)
        waiting = self._invoice(100)
        note = self._credit(inv, rest="keep")
        self.assertEqual((waiting.amount_residual, note.amount_residual), (0, 1080))  # already open invoices first
        following = self._invoice(500)
        self.assertEqual((following.amount_residual, note.amount_residual), (0, 480))
        self.assertEqual(note.algharb_credit_info()["rest"], "keep")

    def test_paid_invoice_money_given_back(self):
        inv = self._invoice(1000)
        self._pay(inv, 1200)
        note = self._credit(inv, rest="refund")
        following = self._invoice(500)
        self.assertEqual((following.amount_residual, note.amount_residual), (600, 1200))  # kept for the refund
        self._pay(note, 1200)
        self.assertEqual(note.amount_residual, 0)
        payment = note.matched_payment_ids
        self.assertEqual((payment.payment_type, payment.amount), ("outbound", 1200))

    def test_partly_paid(self):
        inv = self._invoice(1000)
        self._pay(inv, 900)
        note = self._credit(inv, rest="refund")
        self.assertEqual((inv.amount_residual, note.amount_residual), (0, 900))

    def test_dates_and_states(self):
        inv = self._invoice(1000, date="2026-03-10")
        with self.assertRaises(UserError):
            inv.algharb_credit_create("Avant", date="2026-03-09")
        with self.assertRaises(UserError):
            inv.algharb_credit_create("Futur", date=str(fields.Date.add(fields.Date.today(), days=2)))
        self.assertEqual(self._credit(inv, date="2026-03-20").invoice_date, fields.Date.to_date("2026-03-20"))
        draft = self.init_invoice("out_invoice", partner=self.customer, amounts=[10])
        bill = self.init_invoice("in_invoice", partner=self.customer, amounts=[10], post=True)
        for move in (draft, bill):
            self.assertFalse(move.algharb_credit_info()["can_credit"])
            with self.assertRaises(UserError):
                move.algharb_credit_create("Non")

    def test_billing_right_needed(self):
        inv = self._invoice(1000)
        reader = self.env["res.users"].create({
            "name": "Lecteur", "login": "lecteur.avoir", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("account.group_account_readonly").id, self.env.ref("base.group_user").id])]})
        self.assertFalse(inv.with_user(reader).algharb_credit_info()["can_credit"])
        with self.assertRaises(AccessError):
            inv.with_user(reader).algharb_credit_create("Non")

    def test_printed_document(self):
        inv = self._invoice(1000)
        note = self._credit(inv, reason="Remise oubliée")
        html = self.env["ir.actions.report"]._render_qweb_html("account.report_invoice", note.ids)[0].decode()
        for text in (inv.name, note.name, "Remise oubliée", "Credit Note"):
            self.assertIn(text, html)
        html = self.env["ir.actions.report"]._render_qweb_html("account.report_invoice", inv.ids)[0].decode()
        self.assertNotIn("Remise oubliée", html)

    def test_printed_in_the_language_asked(self):
        self.env["res.lang"]._activate_lang("fr_FR")
        self.env["res.lang"]._activate_lang("ar_001")
        note = self._credit(self._invoice(1000))
        for lang, title in (("fr_FR", "Avoir"), ("ar_001", "إشعار دائن"), (False, "Credit Note")):  # else the customer's
            report = self.env["ir.actions.report"].with_context(algharb_doc_lang=lang)
            html = report._render_qweb_html("account.report_invoice", note.ids)[0].decode()
            self.assertIn(title, html)
