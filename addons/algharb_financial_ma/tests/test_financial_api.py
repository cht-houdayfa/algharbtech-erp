from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestFinancialApi(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        today = fields.Date.context_today(cls.env["res.users"])
        cls.init_invoice("out_invoice", invoice_date=today, amounts=[2500], post=True)

    def test_prepare_and_detail(self):
        Statement = self.env["algharb.financial.statement"].with_company(self.company)
        listing = Statement.algharb_fs_list()
        self.assertTrue(listing["can_edit"])
        self.assertEqual(len(listing["closings"]), 4)
        current = listing["closings"][0]
        with self.assertRaises(UserError):
            Statement.algharb_fs_prepare("2001-06-30")
        st_id = Statement.algharb_fs_prepare(current)
        self.assertEqual(Statement.algharb_fs_prepare(current), st_id)  # computed again, not duplicated
        detail = Statement.browse(st_id).algharb_fs_detail()
        self.assertEqual(detail["net_result"], 2500.0)
        self.assertTrue(detail["balanced"])
        income = {l["key"]: l for l in detail["sections"]["income"]}
        self.assertEqual(income["C_I"]["amount"], 2500.0)
        self.assertTrue(income["C_I"]["label"])
        self.assertTrue(any(l["has_gross"] for l in detail["sections"]["assets"]))
        self.assertEqual(detail["unmapped"], [])
        self.assertEqual(Statement.algharb_fs_list()["statements"][0]["id"], st_id)

    def test_readers_cannot_compute(self):
        reader = self.env["res.users"].create({
            "name": "Reader", "login": "fs-reader", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("account.group_account_readonly").id])],
        })
        Statement = self.env["algharb.financial.statement"].with_user(reader).with_company(self.company)
        self.assertFalse(Statement.algharb_fs_list()["can_edit"])
        with self.assertRaises(AccessError):
            Statement.algharb_fs_prepare(Statement.algharb_fs_list()["closings"][0])
