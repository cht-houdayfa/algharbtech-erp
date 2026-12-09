from datetime import date

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestFixedAssets(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.Asset = cls.env["algharb.asset"]
        cls.categories = {c.key: c for c in cls.env["algharb.asset.category"].search([("company_id", "=", cls.company.id)])}
        cls.supplier = cls.env["res.partner"].create({"name": "Atlas Informatique", "is_company": True})

    def _balance(self, code):
        lines = self.env["account.move.line"].search([
            ("company_id", "=", self.company.id), ("parent_state", "=", "posted"),
            ("account_id.code", "=like", f"{code}%"),
        ])
        return round(sum(lines.mapped("balance")), 2)

    def _bill(self, category, amount, vat=20, when="2026-07-15"):
        taxes = self.company.algharb_ma_purchase_taxes()
        bill = self.env["account.move"].create({
            "move_type": "in_invoice", "partner_id": self.supplier.id, "invoice_date": when,
            "invoice_line_ids": [(0, 0, {
                "name": "Serveur Dell PowerEdge", "quantity": 1, "price_unit": amount,
                "account_id": category.account_asset_id.id, "algharb_asset_category_id": category.id,
                "tax_ids": [(6, 0, [taxes[f"assets_{vat}"]] if vat else [])],
            })],
        })
        bill.action_post()
        return bill

    def test_default_categories_and_taxes(self):
        self.assertTrue({"computers", "cars", "buildings", "furniture"} <= set(self.categories))
        computers = self.categories["computers"]
        self.assertTrue(computers.account_asset_id.code.startswith("2355"))
        self.assertTrue(computers.account_depreciation_id.code.startswith("28355"))
        self.assertTrue(computers.account_expense_id.code.startswith("61935"))
        taxes = self.company.algharb_ma_purchase_taxes()
        self.assertIn("assets_20", taxes)
        self.assertIn("goods_20", taxes)
        self.assertIn("163", self.env["account.tax"].browse(taxes["assets_20"]).name)

    def test_asset_from_bill_and_booking(self):
        bill = self._bill(self.categories["computers"], 12000)
        asset = bill.algharb_asset_ids
        self.assertEqual(len(asset), 1)
        self.assertEqual(asset.gross_value, 12000)
        self.assertEqual(asset.start_date, date(2026, 7, 15))
        self.assertEqual(asset.line_ids.mapped("amount"), [1200, 2400, 2400, 2400, 2400, 1200])
        self.assertEqual(self._balance("34553"), 2400)  # VAT on fixed assets, waiting for payment (then 34551)
        # Posting again (reset and repost) does not duplicate the asset.
        bill.button_draft()
        self.assertFalse(bill.algharb_asset_ids)
        bill.action_post()
        asset = bill.algharb_asset_ids
        self.assertEqual(len(asset), 1)

        overview = self.Asset.algharb_assets_overview()
        self.assertTrue(overview["can_manage"])
        result = self.Asset.algharb_asset_book("2026-12-31")
        self.assertEqual(result["amount"], 1200)
        self.assertEqual(self._balance("61935"), 1200)
        self.assertEqual(self._balance("28355"), -1200)
        self.assertEqual(asset.net_value, 10800)
        with self.assertRaises(UserError):
            self.Asset.algharb_asset_book("2026-12-31")  # nothing left
        with self.assertRaises(UserError):
            bill.button_draft()  # depreciation booked
        with self.assertRaises(UserError):
            asset.years = 4

    def test_existing_asset_and_disposal_with_gain(self):
        asset = self.Asset.browse(self.Asset.algharb_asset_create({
            "name": "Camion Isuzu", "category_id": self.categories["vehicles"].id,
            "acquisition_date": "2024-01-10", "gross": 300000, "years": 5,
            "opening_date": "2025-12-31", "opening_depreciation": 120000,
        }))
        self.assertEqual(asset.line_ids.mapped("amount"), [60000, 60000, 60000])
        self.Asset.algharb_asset_dispose(asset.id, "2027-03-31", 190000)
        self.assertEqual(asset.state, "disposed")
        # 2026 full year + 3 months of 2027.
        self.assertEqual(asset.line_ids.mapped("amount"), [60000, 15000])
        self.assertTrue(all(asset.line_ids.mapped("move_id")))
        move = asset.disposal_move_id
        nbv = 300000 - 120000 - 75000
        self.assertEqual(round(sum(move.line_ids.filtered(lambda l: l.account_id.code.startswith("6513")).mapped("debit")), 2), nbv)
        self.assertEqual(round(sum(move.line_ids.filtered(lambda l: l.account_id.code.startswith("7513")).mapped("credit")), 2), 190000)
        self.assertEqual(round(sum(move.line_ids.filtered(lambda l: l.account_id.code.startswith("2834")).mapped("debit")), 2), 195000)
        with self.assertRaises(UserError):
            self.Asset.algharb_asset_dispose(asset.id, "2027-04-30", 0)

    def test_declining_balance_and_car_cap(self):
        with self.assertRaises(UserError):
            self.Asset.algharb_asset_create({
                "name": "Peugeot 508", "category_id": self.categories["cars"].id, "acquisition_date": "2026-01-05",
                "gross": 600000, "years": 5, "method": "degressive",
            })
        car = self.Asset.browse(self.Asset.algharb_asset_create({
            "name": "Peugeot 508", "category_id": self.categories["cars"].id, "acquisition_date": "2026-01-05",
            "gross": 600000, "years": 5,
        }))
        self.assertEqual(car.line_ids[0].amount, 120000)
        self.assertEqual(car.line_ids[0].non_deductible, 40000)  # above 400,000 TTC
        press = self.Asset.browse(self.Asset.algharb_asset_create({
            "name": "Presse hydraulique", "category_id": self.categories["equipment"].id,
            "acquisition_date": "2026-01-01", "gross": 500000, "years": 10, "method": "degressive",
        }))
        self.assertEqual(press.line_ids[:3].mapped("amount"), [150000, 105000, 73500])
        detail = self.Asset.algharb_asset_detail(press.id)
        self.assertTrue(detail["editable"])
        self.Asset.algharb_asset_update(press.id, {"method": "linear"})
        self.assertEqual(press.line_ids[0].amount, 50000)

    def test_refusals_and_rights(self):
        for values in ({"name": "", "category_id": self.categories["computers"].id, "acquisition_date": "2026-01-01", "gross": 1, "years": 5},
                       {"name": "X", "category_id": 0, "acquisition_date": "2026-01-01", "gross": 1, "years": 5},
                       {"name": "X", "category_id": self.categories["computers"].id, "acquisition_date": "2026-01-01", "gross": 0, "years": 5},
                       {"name": "X", "category_id": self.categories["computers"].id, "acquisition_date": "2026-01-01", "gross": 100, "years": 0},
                       {"name": "X", "category_id": self.categories["computers"].id, "acquisition_date": "2026-01-01",
                        "gross": 100, "years": 5, "opening_date": "2026-06-30", "opening_depreciation": 500}):
            with self.assertRaises(UserError):
                self.Asset.algharb_asset_create(values)
        clerk = self.env["res.users"].create({
            "name": "Clerk", "login": "clerk_assets", "company_id": self.company.id, "company_ids": [(6, 0, self.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("account.group_account_invoice").id])],
        })
        # A billing user posts a bill with a fixed asset line, but cannot manage the register.
        bill = self._bill(self.categories["furniture"], 8000).with_user(clerk)
        self.assertTrue(bill.sudo().algharb_asset_ids)
        self.assertTrue(self.Asset.with_user(clerk).algharb_asset_categories())
        with self.assertRaises(AccessError):
            self.Asset.with_user(clerk).algharb_asset_book(fields.Date.to_string(date(2026, 12, 31)))
