from odoo.exceptions import ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPartnerMoroccanIds(TransactionCase):
    def test_valid_ice(self):
        partner = self.env["res.partner"].create({"name": "Algharb SARL", "ma_ice": "001234567000089"})
        self.assertEqual(partner.ma_ice, "001234567000089")

    def test_invalid_ice_rejected(self):
        for bad in ("12345", "00123456700008A", "0012345670000891"):
            with self.assertRaises(ValidationError):
                self.env["res.partner"].create({"name": "Bad", "ma_ice": bad})

    def test_translations_loaded(self):
        for lang in ("ar_001", "fr_FR"):
            self.env["res.lang"]._activate_lang(lang)
        field = self.env["ir.model.fields"]._get("res.partner", "ma_ice")
        self.assertEqual(field.with_context(lang="fr_FR").help, "Identifiant Commun de l'Entreprise (15 chiffres)")
        self.assertEqual(field.with_context(lang="ar_001").help, "المعرف الموحد للمقاولة (15 رقماً)")


@tagged("post_install", "-at_install")
class TestMoroccanSaleTaxes(TransactionCase):
    def test_standard_rates_available(self):
        company = self.env["res.company"].create({"name": "Test MA", "country_id": self.env.ref("base.ma").id})
        self.env["account.chart.template"].try_loading("ma", company=company, install_demo=False)
        taxes = company.algharb_ma_sale_taxes()
        self.assertEqual(set(taxes), {"20", "10", "0"})
        amounts = {k: self.env["account.tax"].browse(v).amount for k, v in taxes.items()}
        self.assertEqual(amounts, {"20": 20.0, "10": 10.0, "0": 0.0})

    def test_purchase_rates_available(self):
        company = self.env["res.company"].create({"name": "Test MA P", "country_id": self.env.ref("base.ma").id})
        self.env["account.chart.template"].try_loading("ma", company=company, install_demo=False)
        taxes = company.algharb_ma_purchase_taxes()
        self.assertEqual(set(taxes), {"goods_20", "goods_10", "services_20", "services_10"})
        Tax = self.env["account.tax"]
        self.assertTrue(all(Tax.browse(t).type_tax_use == "purchase" for t in taxes.values()))
        self.assertEqual(Tax.browse(taxes["services_10"]).amount, 10)

    def test_current_company_when_no_ids(self):
        taxes = self.env["res.company"].browse().algharb_ma_sale_taxes()
        self.assertIsInstance(taxes, dict)


@tagged("post_install", "-at_install")
class TestMoroccanJournalCodes(TransactionCase):
    def test_journal_codes_are_latin_for_arabic_user(self):
        self.env["res.lang"]._activate_lang("ar_001")
        company = self.env["res.company"].create({"name": "Test MA AR", "country_id": self.env.ref("base.ma").id})
        env = self.env(context=dict(self.env.context, lang="ar_001"))
        env["account.chart.template"].try_loading("ma", company=company, install_demo=False)
        journals = self.env["account.journal"].search([("company_id", "=", company.id)])
        self.assertTrue(journals)
        self.assertTrue(all(j.code.isascii() for j in journals), journals.mapped("code"))
        self.assertIn("FAC", journals.filtered(lambda j: j.type == "sale").mapped("code"))
