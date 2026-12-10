import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.school import combined_discount, net_amount, normalize_massar, school_months, sibling_discounts, valid_massar


class TestSchoolHelpers(unittest.TestCase):
    def test_massar(self):
        self.assertTrue(valid_massar("G134567890"))
        self.assertTrue(valid_massar(" g134 567 890 "))
        self.assertEqual(normalize_massar("g 134567890"), "G134567890")
        self.assertFalse(valid_massar("1345678901"))
        self.assertFalse(valid_massar("G12345"))

    def test_months(self):
        months = school_months(date(2026, 9, 7), date(2027, 6, 30))
        self.assertEqual(len(months), 10)
        self.assertEqual((months[0], months[3], months[-1]), (date(2026, 9, 1), date(2026, 12, 1), date(2027, 6, 1)))

    def test_discounts(self):
        self.assertEqual(combined_discount(10, 50), D("55.00"))
        self.assertEqual(combined_discount(0, 0), D("0.00"))
        self.assertEqual(combined_discount(100, 20), D("100.00"))
        self.assertEqual(combined_discount(150), D("100.00"))
        disc = sibling_discounts([("b", 2), ("a", 1), ("c", 3)], 10)
        self.assertEqual((disc["a"], disc["b"], disc["c"]), (D("0"), D("10"), D("10")))
        self.assertEqual(net_amount(1200, 10), D("1080.00"))
        self.assertEqual(net_amount(1250, D("55")), D("562.50"))


if __name__ == "__main__":
    unittest.main()
