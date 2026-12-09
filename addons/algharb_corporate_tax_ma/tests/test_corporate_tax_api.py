from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestCorporateTaxApi(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        today = fields.Date.context_today(cls.env["res.users"])
        cls.init_invoice("out_invoice", invoice_date=today, amounts=[2000000], post=True)
        cls.init_invoice("in_invoice", invoice_date=today, amounts=[500000], post=True)

    def test_prepare_adjust_book(self):
        Tax = self.env["algharb.corporate.tax"].with_company(self.company)
        listing = Tax.algharb_is_list()
        self.assertTrue(listing["can_edit"])
        current = listing["closings"][0]
        with self.assertRaises(UserError):
            Tax.algharb_is_prepare("2001-06-30")
        ret = Tax.browse(Tax.algharb_is_prepare(current))
        self.assertEqual(Tax.algharb_is_prepare(current), ret.id)
        detail = ret.algharb_is_detail()
        self.assertEqual((detail["accounting_result"], detail["is_amount"]), (1500000.0, 300000.0))
        self.assertEqual(detail["deadline"][5:], "03-31")

        with self.assertRaises(UserError):
            ret.algharb_is_save(adjustments=[{"kind": "add", "name": "", "amount": 10}])
        with self.assertRaises(UserError):
            ret.algharb_is_save(losses_carried=-5)
        ret.algharb_is_save(adjustments=[{"kind": "add", "name": "Fines", "amount": "100000"}], instalments_paid=50000)
        detail = ret.algharb_is_detail()
        self.assertEqual(detail["taxable_profit"], 1600000.0)
        self.assertEqual(detail["instalments_paid"], 50000.0)
        self.assertEqual([a["name"] for a in detail["adjustments"]], ["Fines"])
        self.assertEqual(len(detail["instalments"]), 4)

        move = ret.algharb_is_post()
        self.assertTrue(move)
        self.assertEqual(ret.algharb_is_detail()["move"], move)
        with self.assertRaises(UserError):
            ret.algharb_is_save(cm_reduced=True)
        ret.algharb_is_reset()
        self.assertEqual((ret.state, ret.move_id.id), ("computed", False))

    def test_readers_cannot_prepare(self):
        reader = self.env["res.users"].create({
            "name": "Reader", "login": "is-reader", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_readonly").id])],
        })
        Tax = self.env["algharb.corporate.tax"].with_user(reader).with_company(self.company)
        self.assertFalse(Tax.algharb_is_list()["can_edit"])
        with self.assertRaises(AccessError):
            Tax.algharb_is_prepare(Tax.algharb_is_list()["closings"][0])
