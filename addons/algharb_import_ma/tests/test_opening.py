import base64

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


def file(name, text):
    return {"filename": name, "data_b64": base64.b64encode(text.encode("utf-8-sig")).decode()}


BALANCES = file("balance.csv", (
    "Compte;Intitulé;Débit;Crédit\n"
    "5141;Banque;150000;\n"
    "3421;Clients;20000;\n"
    "4411;Fournisseurs;;6000\n"
    "1111;Capital;;100000\n"
    "4455;TVA facturée;;4000\n"
))
ITEMS = file("impayes.csv", (
    "Tiers;ICE;Client ou fournisseur;N° facture;Date facture;Échéance;Reste à payer\n"
    "Atlas Matériaux;001234567000089;Client;FA-2026-101;30/11/2026;31/12/2026;12000\n"
    "Hôtel Zitoun;;Client;FA-2026-102;2026-12-15;;8000\n"
    "Sahara Trans;;Fournisseur;F-88;20/12/2026;15/01/2027;6000\n"
))


@tagged("post_install", "-at_install")
class TestOpening(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        company = cls.env["res.company"].create({"name": "Opening MA", "country_id": cls.env.ref("base.ma").id})
        cls.env["account.chart.template"].try_loading("ma", company=company, install_demo=False)
        cls.company = company
        cls.user = new_test_user(
            cls.env, login="opening_admin", company_id=company.id, company_ids=[(6, 0, [company.id])],
            groups="base.group_user,base.group_partner_manager,account.group_account_manager",
        )
        cls.Opening = cls.env["algharb.opening"].with_user(cls.user).with_company(company)
        cls.atlas = cls.env["res.partner"].create({"name": "Atlas Matériaux", "ma_ice": "001234567000089", "is_company": True})

    def test_preview(self):
        result = self.Opening.algharb_opening_preview("2027-01-01", BALANCES, ITEMS)
        summary = result["summary"]
        self.assertEqual(summary["date"], "2026-12-31")
        self.assertEqual([r["action"] for r in result["balances"]["rows"]], ["line", "detail", "detail", "line", "line"])
        self.assertEqual(result["balances"]["rows"][0]["account"]["code"], "514100")
        self.assertEqual([r["action"] for r in result["items"]["rows"]], ["line", "create", "create"])
        self.assertEqual(result["items"]["rows"][0]["partner"]["id"], self.atlas.id)
        self.assertEqual((summary["debit"], summary["credit"], summary["difference"]), (170000, 110000, 60000))
        self.assertEqual((summary["checks"], summary["errors"]), ([], 0))
        self.assertTrue(summary["can_import"])
        self.assertFalse(self.env["res.partner"].search([("name", "=", "Sahara Trans")]))

    def test_apply_and_replace(self):
        result = self.Opening.algharb_opening_apply("2027-01-01", BALANCES, ITEMS)
        move = self.env["account.move"].browse(result["id"])
        self.assertEqual(self.company.account_opening_move_id, move)
        self.assertEqual((move.state, str(move.date)), ("posted", "2026-12-31"))
        self.assertEqual(result["difference"], 60000)
        balancing = move.line_ids.filtered(lambda l: l.account_id.account_type == "equity_unaffected")
        self.assertEqual(balancing.credit, 60000)
        receivable = move.line_ids.filtered(lambda l: l.account_id.account_type == "asset_receivable")
        self.assertEqual(sorted(receivable.mapped("debit")), [8000, 12000])
        atlas_line = receivable.filtered(lambda l: l.partner_id == self.atlas)
        self.assertEqual(str(atlas_line.date_maturity), "2026-12-31")
        self.assertIn("FA-2026-101", atlas_line.name)
        sahara = self.env["res.partner"].search([("name", "=", "Sahara Trans")])
        self.assertEqual(sahara.supplier_rank, 1)
        payable = move.line_ids.filtered(lambda l: l.partner_id == sahara)
        self.assertEqual((payable.credit, payable.account_id.account_type), (6000, "liability_payable"))
        self.assertEqual(self.atlas.with_company(self.company).credit, 12000)
        # a corrected file replaces the entry while nothing is matched with it
        again = self.Opening.algharb_opening_apply("2027-01-01", BALANCES, None)
        self.assertEqual(again["id"], move.id)
        self.assertFalse(move.line_ids.filtered("partner_id"))
        self.assertEqual(move.state, "posted")

    def test_checks_and_errors(self):
        wrong = file("impayes.csv", "Tiers;Client ou fournisseur;Montant\nAtlas Matériaux;Client;5000\n")
        result = self.Opening.algharb_opening_preview("2027-01-01", BALANCES, wrong)
        kinds = {c["kind"]: c for c in result["summary"]["checks"]}
        self.assertEqual((kinds["asset_receivable"]["balance"], kinds["asset_receivable"]["detail"]), (20000, 5000))
        with self.assertRaises(UserError):
            self.Opening.algharb_opening_apply("2027-01-01", BALANCES, wrong)
        unknown = file("b.csv", "Compte;Solde\n9876;100\n5141;100\n")
        result = self.Opening.algharb_opening_preview("2027-01-01", unknown)
        self.assertEqual(result["balances"]["rows"][0]["errors"], ["account"])
        with self.assertRaises(UserError) as caught:
            self.Opening.algharb_opening_preview("2027-01-01")
        self.assertEqual(caught.exception.args[0], "no_file")

    def test_rights(self):
        clerk = new_test_user(self.env, login="opening_clerk", company_id=self.company.id,
                              company_ids=[(6, 0, [self.company.id])], groups="base.group_user,account.group_account_invoice")
        Opening = self.env["algharb.opening"].with_user(clerk).with_company(self.company)
        self.assertFalse(Opening.algharb_opening_preview("2027-01-01", BALANCES)["summary"]["can_import"])
        with self.assertRaises(AccessError):
            Opening.algharb_opening_apply("2027-01-01", BALANCES)
