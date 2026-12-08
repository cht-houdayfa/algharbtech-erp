import base64
import io
import zipfile
from xml.etree import ElementTree as ET

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestVatReturn(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        tax = cls.env["account.tax"]
        cls.sale20 = tax.create({"name": "TVA 20 test", "amount": 20, "type_tax_use": "sale"})
        cls.sale10 = tax.create({"name": "TVA 10 test", "amount": 10, "type_tax_use": "sale"})
        cls.buy20 = tax.create({"name": "TVA ded 20 test", "amount": 20, "type_tax_use": "purchase"})
        cls.supplier = cls.env["res.partner"].create({"name": "Souss Fournitures", "ma_if": "1234567",
                                                      "ma_ice": "001525874000045"})
        d = fields.Date.from_string
        # Sales: 1 000 at 20 % (fully paid in Nov), 2 000 at 10 % (half paid in Nov).
        cls.inv1 = cls.init_invoice("out_invoice", invoice_date=d("2026-11-05"), amounts=[1000], taxes=cls.sale20, post=True)
        cls.inv2 = cls.init_invoice("out_invoice", invoice_date=d("2026-11-06"), amounts=[2000], taxes=cls.sale10, post=True)
        cls._register_payment(cls.inv1, payment_date=d("2026-11-10"))
        cls._register_payment(cls.inv2, payment_date=d("2026-11-12"), amount=1100)
        # Purchase: 500 at 20 %, paid in Nov; another bill unpaid.
        cls.bill = cls.init_invoice("in_invoice", partner=cls.supplier, invoice_date=d("2026-11-03"),
                                    amounts=[500], taxes=cls.buy20, post=True)
        cls.bill.ref = "FS-118"
        cls._register_payment(cls.bill, payment_date=d("2026-11-20"))
        cls.init_invoice("in_invoice", partner=cls.supplier, invoice_date=d("2026-11-04"),
                         amounts=[800], taxes=cls.buy20, post=True)

    def _return(self, **vals):
        return self.env["algharb.vat.return"].create({
            "company_id": self.company.id, "year": 2026, "period": 11, "periodicity": "monthly", **vals,
        })

    def test_cash_basis(self):
        ret = self._return(regime="cash")
        ret.action_compute()
        collected = {l.rate: (l.base, l.tax) for l in ret.collected_line_ids}
        self.assertEqual(collected, {20.0: (1000.0, 200.0), 10.0: (1000.0, 100.0)})
        self.assertEqual(ret.deduction_line_ids.mapped("tax"), [100.0])
        line = ret.deduction_line_ids
        self.assertEqual((line.number, line.partner_id, line.payment_mode), ("FS-118", self.supplier, "transfer"))
        self.assertEqual((ret.collected_tax, ret.deductible_tax, ret.vat_due), (300.0, 100.0, 200.0))

    def test_invoice_basis(self):
        ret = self._return(regime="accrual")
        ret.action_compute()
        self.assertEqual(ret.collected_tax, 400.0)  # 200 + 200, paid or not
        self.assertEqual(ret.deductible_tax, 100.0)  # deduction still needs payment

    def test_other_month_is_empty(self):
        ret = self._return(regime="cash", period=10)
        ret.action_compute()
        self.assertFalse(ret.collected_line_ids or ret.deduction_line_ids)

    def test_credit_carried_forward(self):
        previous = self._return(period=10, previous_credit=500)
        previous.action_compute()
        self.assertEqual(previous.credit, 500.0)
        previous.action_done()
        ret = self._return(regime="cash")
        self.assertEqual(ret.previous_credit, 500.0)
        ret.action_compute()
        self.assertEqual((ret.vat_due, ret.credit), (0.0, 300.0))
        with self.assertRaises(UserError):
            previous.previous_credit = 0

    def test_edi_export(self):
        ret = self._return(regime="cash", prorata=80)
        ret.action_compute()
        ret.action_export_edi()
        self.assertEqual(ret.edi_filename, "releve_deductions_2026_11.zip")
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(ret.edi_file))) as z:
            root = ET.fromstring(z.read("releve_deductions_2026_11.xml"))
        self.assertEqual(root.findtext("identifiantFiscal"), "40123456")
        rd = root.find("releveDeductions/rd")
        self.assertEqual(
            [rd.findtext(t) for t in ("num", "mht", "tva", "ttc", "refF/if", "refF/ice", "tx", "prorata", "mp/id", "dpai")],
            ["FS-118", "500.00", "100.00", "600.00", "1234567", "001525874000045", "20.00", "80", "4", "2026-11-20"],
        )
        self.assertEqual(ret.vat_due, 220.0)  # 300 - 100 x 80 %

    def test_supplier_identifiers_required(self):
        self.supplier.write({"ma_if": False, "ma_ice": False})
        ret = self._return(regime="cash")
        ret.action_compute()
        with self.assertRaises(UserError):
            ret.action_export_edi()

    def test_payment_date_not_bill_accounting_date(self):
        # Bills can be booked on the last day of the month: the deduction follows the payment.
        d = fields.Date.from_string
        bill = self.init_invoice("in_invoice", partner=self.supplier, invoice_date=d("2026-11-03"),
                                 amounts=[100], taxes=self.buy20)
        bill.date = d("2026-11-30")
        bill.action_post()
        self._register_payment(bill, payment_date=d("2026-11-20"))
        ret = self._return(regime="cash")
        ret.action_compute()
        line = ret.deduction_line_ids.filtered(lambda l: l.move_id == bill)
        self.assertEqual((line.payment_date, line.tax), (d("2026-11-20"), 20.0))

    def test_api_flow(self):
        Return = self.env["algharb.vat.return"].with_company(self.company)
        self.company.ma_vat_periodicity = "monthly"
        rid = Return.algharb_vat_prepare(2026, 11)
        self.assertEqual(Return.algharb_vat_prepare(2026, 11), rid, "the same period is reopened, not duplicated")
        ret = Return.browse(rid)
        detail = ret.algharb_vat_detail()
        self.assertEqual(detail["state"], "computed")
        self.assertEqual(detail["deadline"], "2026-12-31")
        self.assertEqual(len(detail["deductions"]), 1)
        self.assertEqual(detail["deductions"][0]["number"], "FS-118")
        self.assertEqual(detail["missing_ids"], [])
        ret.algharb_vat_set(previous_credit=50, prorata=100)
        self.assertEqual(ret.algharb_vat_detail()["previous_credit"], 50)
        self.assertTrue(ret.algharb_vat_export().endswith(".zip"))
        ret.algharb_vat_file()
        with self.assertRaises(UserError):
            ret.algharb_vat_recompute()
        ret.algharb_vat_reopen()
        self.assertEqual(ret.state, "draft")
        overview = Return.algharb_vat_overview()
        self.assertIn(rid, [r["id"] for r in overview["returns"]])
        self.assertTrue(overview["can_edit"])
