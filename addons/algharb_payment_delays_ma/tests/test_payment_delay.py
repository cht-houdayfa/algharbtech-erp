from datetime import timedelta
from decimal import Decimal

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon

from ..lib.payment_delays import fine_rate, months_late, quarter_dates


@tagged("post_install", "-at_install")
class TestPaymentDelays(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        cls.company.algharb_policy_rate = 2.25
        cls.supplier = cls.env["res.partner"].create({"name": "Fournisseur Atlas", "is_company": True, "ma_ice": "002345678000012"})
        cls.Decl = cls.env["algharb.payment.delay"].with_company(cls.company)
        cls.quarters = cls.Decl.algharb_pd_list()["quarters"]
        last = cls.quarters[0]
        cls.start, cls.end = quarter_dates(last["year"], last["quarter"])

        def bill(day, amount, ref):
            move = cls.init_invoice("in_invoice", partner=cls.supplier, invoice_date=day, amounts=[amount])
            move.write({"ref": ref, "invoice_payment_term_id": False})
            move.invoice_date_due = day
            move.action_post()
            return move

        # Due 10 days before the quarter (60 days without terms), never paid.
        cls.unpaid = bill(cls.start - timedelta(days=70), 10000, "F-UNPAID")
        # Due before the quarter, paid 20 days into it.
        cls.late = bill(cls.start - timedelta(days=70), 20000, "F-LATE")
        cls._pay(cls.late, cls.start + timedelta(days=20))
        # Paid within its term.
        cls.on_time = bill(cls.start - timedelta(days=10), 5000, "F-ONTIME")
        cls._pay(cls.on_time, cls.start + timedelta(days=5))

    @classmethod
    def _pay(cls, move, day):
        cls.env["account.payment.register"].with_context(active_model="account.move", active_ids=move.ids).create(
            {"payment_date": day},
        )._create_payments()

    def _expected(self, move, until):
        due = move.invoice_date + timedelta(days=60)
        return round(float(Decimal(str(abs(move.amount_total_signed))) * fine_rate(months_late(due, until), Decimal("0.0225"))), 2)

    def test_quarter_fines_disputes_and_filing(self):
        last = self.quarters[0]
        decl = self.Decl.browse(self.Decl.algharb_pd_prepare(last["year"], last["quarter"]))
        detail = decl.algharb_pd_detail()
        self.assertEqual(detail["deadline"], fields.Date.to_string(
            (self.end + timedelta(days=32)).replace(day=1) - timedelta(days=1)))
        by_ref = {l["reference"]: l for l in detail["lines"]}
        self.assertEqual(set(by_ref), {"F-UNPAID", "F-LATE"})
        self.assertEqual(by_ref["F-UNPAID"]["fine"], self._expected(self.unpaid, self.end))
        self.assertEqual(by_ref["F-LATE"]["fine"], self._expected(self.late, self.start + timedelta(days=20)))
        self.assertEqual(by_ref["F-LATE"]["paid_late"], abs(self.late.amount_total_signed))
        self.assertEqual(by_ref["F-UNPAID"]["ice"], "002345678000012")
        self.assertAlmostEqual(detail["total_fine"], by_ref["F-UNPAID"]["fine"] + by_ref["F-LATE"]["fine"])

        decl.algharb_pd_set_disputed(by_ref["F-UNPAID"]["id"], True)
        lines = {l["reference"]: l for l in decl.algharb_pd_detail()["lines"]}
        self.assertTrue(lines["F-UNPAID"]["disputed"])
        self.assertEqual(lines["F-UNPAID"]["fine"], 0)
        decl.algharb_pd_set_disputed(lines["F-UNPAID"]["id"], False)

        with self.assertRaises(UserError):
            decl.algharb_pd_file(fields.Date.to_string(self.end))
        decl.algharb_pd_file()
        self.assertEqual(decl.state, "filed")
        with self.assertRaises(UserError):
            decl.algharb_pd_set_disputed(decl.line_ids[0].id, True)
        self.assertEqual(self.Decl.algharb_pd_prepare(last["year"], last["quarter"]), decl.id)  # filed: not recomputed
        decl.algharb_pd_reopen()
        self.assertEqual(decl.state, "computed")

    def test_previous_fines_are_deducted(self):
        earlier, last = self.quarters[1], self.quarters[0]
        first = self.Decl.browse(self.Decl.algharb_pd_prepare(earlier["year"], earlier["quarter"]))
        first_fine = {l.reference: l.fine for l in first.line_ids}.get("F-UNPAID", 0.0)
        self.assertGreater(first_fine, 0)
        first.algharb_pd_file()
        second = self.Decl.browse(self.Decl.algharb_pd_prepare(last["year"], last["quarter"]))
        line = second.line_ids.filtered(lambda l: l.reference == "F-UNPAID")
        self.assertEqual(line.fine_previous, first_fine)
        self.assertAlmostEqual(line.fine, self._expected(self.unpaid, self.end) - first_fine, places=2)
        second.algharb_pd_file()
        with self.assertRaises(UserError):
            first.algharb_pd_reopen()

    def test_rate_and_rights(self):
        with self.assertRaises(UserError):
            self.Decl.algharb_pd_prepare(2001, 1)
        with self.assertRaises(UserError):
            self.Decl.algharb_pd_set_rate("abc")
        self.assertEqual(self.Decl.algharb_pd_set_rate("2.5"), 2.5)
        self.assertEqual(self.company.algharb_policy_rate, 2.5)
        reader = self.env["res.users"].create({
            "name": "Reader", "login": "pd-reader", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_readonly").id])],
        })
        Decl = self.env["algharb.payment.delay"].with_user(reader).with_company(self.company)
        self.assertFalse(Decl.algharb_pd_list()["can_edit"])
        with self.assertRaises(AccessError):
            Decl.algharb_pd_prepare(self.quarters[0]["year"], self.quarters[0]["quarter"])
