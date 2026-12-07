import base64

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestBankReconcile(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.bank = cls.company_data["default_journal_bank"]
        cls.company_data["company"].partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        cls.customer = cls.env["res.partner"].create({"name": "Souk Pro SARL", "is_company": True, "ma_ice": "001525478000042"})
        cls.supplier = cls.env["res.partner"].create({"name": "Casa Telecom", "is_company": True})
        d = fields.Date.from_string
        cls.invoice = cls.init_invoice("out_invoice", partner=cls.customer, invoice_date=d("2026-11-02"),
                                       amounts=[1200], post=True)
        cls.bill = cls.init_invoice("in_invoice", partner=cls.supplier, invoice_date=d("2026-11-02"),
                                    amounts=[600], post=True)
        cls.Line = cls.env["account.bank.statement.line"]

    def _import(self, rows):
        csv = "Date opération;Date valeur;Libellé;Débit;Crédit\n" + "\n".join(rows) + "\n"
        return self.Line.algharb_import_csv(self.bank.id, base64.b64encode(csv.encode("cp1252")), "releve.csv")

    def _line(self, label):
        return self.Line.search([("journal_id", "=", self.bank.id), ("payment_ref", "=", label)])

    def _aml(self, move):
        return move.line_ids.filtered(lambda l: l.account_id.account_type in ("asset_receivable", "liability_payable"))

    def test_import_is_idempotent(self):
        rows = [f"03/11/2026;03/11/2026;VIR RECU {self.invoice.name};;1 200,00", "04/11/2026;04/11/2026;FRAIS;45,00;"]
        self.assertEqual(self._import(rows)["created"], 2)
        self.assertEqual(self._import(rows), {"created": 0, "skipped": 2, "file": "releve.csv"})
        self.assertEqual(self._line("FRAIS").amount, -45.0)
        with self.assertRaises(UserError):
            self.Line.algharb_import_csv(self.bank.id, base64.b64encode(b"a;b\n1;2\n"))

    def test_suggest_and_reconcile_invoice_and_bill(self):
        self._import([f"03/11/2026;;VIR RECU SOUK PRO {self.invoice.name};;1 200,00",
                      "05/11/2026;;PRLV CASA TELECOM NOV;600,00;"])
        incoming = self._line(f"VIR RECU SOUK PRO {self.invoice.name}")
        best = incoming.algharb_candidates()[0]
        self.assertEqual(best["id"], self._aml(self.invoice).id)
        self.assertGreaterEqual(best["score"], 90)
        incoming.algharb_reconcile([best["id"]])
        self.assertTrue(incoming.is_reconciled)
        self.assertIn(self.invoice.payment_state, ("paid", "in_payment"))

        outgoing = self._line("PRLV CASA TELECOM NOV")
        best = outgoing.algharb_candidates()[0]
        self.assertEqual(best["id"], self._aml(self.bill).id)
        outgoing.algharb_reconcile([best["id"]])
        self.assertTrue(outgoing.is_reconciled)
        self.assertIn(self.bill.payment_state, ("paid", "in_payment"))
        with self.assertRaises(UserError):
            outgoing.algharb_reconcile([best["id"]])

        incoming.algharb_undo()
        self.assertFalse(incoming.is_reconciled)
        self.assertEqual(self.invoice.payment_state, "not_paid")

    def test_partial_and_over_payment(self):
        self._import(["03/11/2026;;ACOMPTE SOUK;;500,00", "04/11/2026;;SOLDE SOUK;;1 000,00"])
        first = self._line("ACOMPTE SOUK")
        first.algharb_reconcile([self._aml(self.invoice).id])
        self.assertTrue(first.is_reconciled)
        self.assertAlmostEqual(self.invoice.amount_residual, 700.0)
        second = self._line("SOLDE SOUK")
        second.algharb_reconcile([self._aml(self.invoice).id])
        self.assertIn(self.invoice.payment_state, ("paid", "in_payment"))
        self.assertFalse(second.is_reconciled)  # 300 still unexplained
        self.assertAlmostEqual(second.amount_residual, -300.0)

    def test_bank_fees(self):
        self._import(["04/11/2026;;FRAIS TENUE DE COMPTE;45,00;"])
        fee = self._line("FRAIS TENUE DE COMPTE")
        self.assertEqual(fee.algharb_candidates(), [])
        fee.algharb_write_off("bank_fees")
        self.assertTrue(fee.is_reconciled)
        expense = fee.move_id.line_ids.filtered(lambda l: l.account_id.code.startswith("61473"))
        self.assertAlmostEqual(expense.debit, 45.0)

    def test_overview(self):
        self._import([f"03/11/2026;;VIR {self.invoice.name};;1 200,00", "04/11/2026;;FRAIS;45,00;"])
        data = self.Line.algharb_reconcile_overview(self.bank.id)
        self.assertEqual(data["open_count"], 2)
        self.assertEqual(data["open"][0]["candidates"][0]["move_name"], self.invoice.name)
        self.env["account.bank.statement.line"].browse(data["open"][0]["id"]).algharb_reconcile(
            [data["open"][0]["candidates"][0]["id"]])
        data = self.Line.algharb_reconcile_overview(self.bank.id)
        self.assertEqual(data["open_count"], 1)
        self.assertEqual(data["done"][0]["matched"], [self.invoice.name])
