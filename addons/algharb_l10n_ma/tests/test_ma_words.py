import unittest

from ..lib.words import amount_in_words, lang_code, split_amount

try:
    from num2words import num2words
except ImportError:  # an Odoo requirement; absent from a bare Python
    num2words = None


class TestSplit(unittest.TestCase):
    def test_split(self):
        self.assertEqual(split_amount(7958.11), (7958, 11))
        self.assertEqual(split_amount(0.105), (0, 11))
        self.assertEqual(split_amount(-12.5), (12, 50))

    def test_lang(self):
        self.assertEqual(lang_code("ar_001"), "ar")
        self.assertEqual(lang_code("fr_FR"), "fr")
        self.assertIsNone(lang_code("es_ES"))
        self.assertIsNone(lang_code(False))


@unittest.skipIf(num2words is None, "num2words is not installed")
class TestWords(unittest.TestCase):
    def say(self, amount, code, lang, fallback=None):
        return amount_in_words(amount, code, lang, num2words, fallback)

    def test_french(self):
        self.assertEqual(self.say(7958.11, "MAD", "fr_FR"), "sept mille neuf cent cinquante-huit dirhams et onze centimes")
        self.assertEqual(self.say(1, "MAD", "fr_FR"), "un dirham")
        self.assertEqual(self.say(1000000, "MAD", "fr_FR"), "un million de dirhams")
        self.assertEqual(self.say(740, "EUR", "fr_FR"), "sept cent quarante euros")

    def test_english(self):
        self.assertEqual(self.say(2.01, "USD", "en_US"), "two dollars and one cent")
        self.assertEqual(self.say(1200, "MAD", "en_US"), "one thousand two hundred dirhams")

    def test_arabic(self):
        self.assertEqual(self.say(1, "MAD", "ar_001"), "درهم واحد")
        self.assertEqual(self.say(2, "MAD", "ar_001"), "درهمان")
        self.assertEqual(self.say(5, "MAD", "ar_001"), "خمسة دراهم")
        self.assertTrue(self.say(7958.11, "MAD", "ar_001").endswith("درهم وأحد عشر سنتيم"))

    def test_unknown_currency_uses_odoo_labels(self):
        self.assertEqual(self.say(3, "CHF", "fr_FR", ("Franc", "Centimes")), "trois Franc")

    def test_other_language(self):
        self.assertIsNone(self.say(3, "MAD", "es_ES"))
