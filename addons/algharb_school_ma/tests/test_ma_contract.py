import unittest

from ..lib.contract_text import DEFAULT_CLAUSES, FEES_ONLINE, fill, html_to_text, lang_key, text_to_html, without_fees_online, wrong_language


class TestContractText(unittest.TestCase):
    def test_round_trip(self):
        for text in DEFAULT_CLAUSES.values():
            self.assertEqual(html_to_text(text_to_html(text)), text)

    def test_headings_paragraphs_and_escaping(self):
        self.assertEqual(text_to_html("## A & B\nline 1\nline 2\n\n<b>x</b>"),
                         "<h3>A &amp; B</h3><p>line 1<br/>line 2</p><p>&lt;b&gt;x&lt;/b&gt;</p>")

    def test_same_clauses_in_three_languages(self):
        counts = {k: v.count("## ") for k, v in DEFAULT_CLAUSES.items()}
        self.assertEqual(set(counts), {"ar", "fr", "en"})
        self.assertEqual(len(set(counts.values())), 1)

    def test_fill_and_lang(self):
        self.assertEqual(fill("{school} – {year}", "Al Amal", "2026-2027"), "Al Amal – 2026-2027")
        self.assertEqual((lang_key("ar_001"), lang_key("fr_FR"), lang_key("en_US"), lang_key(None)), ("ar", "fr", "en", "en"))

    def test_wrong_language(self):
        fr, ar, en = (text_to_html(DEFAULT_CLAUSES[k]) for k in ("fr", "ar", "en"))
        self.assertEqual(wrong_language({"en_US": fr, "fr_FR": fr, "ar_001": fr}), ["ar_001", "en_US"])
        self.assertEqual(wrong_language({"en_US": ar, "fr_FR": ar, "ar_001": ar}), ["en_US", "fr_FR"])
        self.assertEqual(wrong_language({"en_US": en, "fr_FR": en, "ar_001": en}), ["ar_001", "fr_FR"])
        self.assertEqual(wrong_language({"en_US": en, "fr_FR": fr, "ar_001": ar}), [])
        self.assertEqual(wrong_language({"fr_FR": fr}), [])

    def test_fees_no_longer_published_online(self):
        for (old, new), code in zip(FEES_ONLINE, ("fr", "ar", "en")):
            self.assertIn(new, DEFAULT_CLAUSES[code])
            self.assertNotIn(old, DEFAULT_CLAUSES[code])
            before = text_to_html(DEFAULT_CLAUSES[code].replace(new, old) + "\n\nOur own clause")
            after = text_to_html(DEFAULT_CLAUSES[code] + "\n\nOur own clause")
            self.assertNotEqual(before, after)
            self.assertEqual(without_fees_online(before), after)
            self.assertEqual(without_fees_online(before.replace("&#x27;", "'")).replace("'", "&#x27;"), after)
            self.assertEqual(without_fees_online(after), after)
        self.assertEqual(without_fees_online("<p>Fees rewritten by the school.</p>"), "<p>Fees rewritten by the school.</p>")


if __name__ == "__main__":
    unittest.main()
