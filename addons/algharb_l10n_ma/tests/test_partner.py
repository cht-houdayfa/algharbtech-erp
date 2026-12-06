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
