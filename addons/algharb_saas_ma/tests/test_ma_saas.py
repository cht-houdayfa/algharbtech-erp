import unittest
from datetime import date

from ..lib import ma_saas


class TestSaasHelpers(unittest.TestCase):
    def test_suggest_slug(self):
        self.assertEqual(ma_saas.suggest_slug("Souk Pro SARL"), "souk-pro")
        self.assertEqual(ma_saas.suggest_slug("Riad Fès Hôtel"), "riad-fes-hotel")
        self.assertEqual(ma_saas.suggest_slug("شركة الأطلس"), "")

    def test_slug_rules(self):
        self.assertIsNone(ma_saas.slug_error("souk-pro"))
        self.assertIsNone(ma_saas.slug_error("atlas24"))
        for bad in ("", "ab", "-souk", "souk-", "Souk", "souk_pro", "a" * 31):
            self.assertEqual(ma_saas.slug_error(bad), "slug_format", bad)
        self.assertEqual(ma_saas.slug_error("admin"), "slug_reserved")
        self.assertEqual(ma_saas.slug_error("souk--pro"), "slug_reserved")

    def test_signup_errors(self):
        good = {"company": "Souk Pro", "ice": "001525487000032", "email": "karim@soukpro.ma",
                "password": "Souk-Pro-2026", "contact": "Karim", "slug": "souk-pro"}
        self.assertEqual(ma_saas.signup_errors(good), [])
        bad = dict(good, ice="1234", email="x@", password="short", slug="www")
        self.assertEqual(ma_saas.signup_errors(bad), ["ice", "email", "password", "slug_reserved"])

    def test_add_month(self):
        self.assertEqual(ma_saas.add_month(date(2026, 1, 31)), date(2026, 2, 28))
        self.assertEqual(ma_saas.add_month(date(2028, 1, 31)), date(2028, 2, 29))
        self.assertEqual(ma_saas.add_month(date(2026, 12, 15)), date(2027, 1, 15))


if __name__ == "__main__":
    unittest.main()
