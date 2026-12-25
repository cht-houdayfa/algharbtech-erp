import unittest

from ..lib.privacy import without


class TestWithout(unittest.TestCase):
    """The health text copied into a pupil's note at admission is taken out, the office's own words stay."""

    def test_exact_copy(self):
        self.assertEqual(without("Asthme", "Asthme"), "")
        self.assertEqual(without("Asthme\r\nmidi ", "Asthme\nmidi"), "")

    def test_office_words_stay(self):
        self.assertEqual(without("Asthme\nFrère de Lina", "Asthme"), "Frère de Lina")
        self.assertEqual(without("Avant\nAsthme\nAprès", "Asthme"), "Avant\nAprès")

    def test_only_whole_lines(self):
        self.assertEqual(without("Non asthmatique, RAS", "RAS"), "Non asthmatique, RAS")

    def test_nothing_to_take_out(self):
        self.assertEqual(without("Bourse", "Asthme"), "Bourse")
        self.assertEqual(without(None, "Asthme"), "")
        self.assertEqual(without("Bourse", ""), "Bourse")
