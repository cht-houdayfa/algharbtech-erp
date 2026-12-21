import unittest

from ..lib.contract_text import DEFAULT_CLAUSES, fill, html_to_text, lang_key, text_to_html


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


if __name__ == "__main__":
    unittest.main()
