import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.school import mention, ranks, subject_average, valid_mark, weighted_average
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


class TestGrades(unittest.TestCase):
    def test_averages(self):
        self.assertEqual(subject_average([12, None, 15.5]), D("13.75"))
        self.assertIsNone(subject_average([None, ""]))
        self.assertEqual(weighted_average([(D("14"), 4), (D("10"), 2), (None, 3)]), D("12.67"))
        self.assertIsNone(weighted_average([(None, 2)]))
        self.assertEqual(ranks({"a": D("15"), "b": D("17"), "c": D("15"), "d": D("9"), "e": None}),
                         {"b": 1, "a": 2, "c": 2, "d": 4, "e": None})
        self.assertEqual(mention(D("16")), "excellent")
        self.assertEqual(mention(D("13.99")), "good")
        self.assertEqual(mention(D("9.5")), "insufficient")
        self.assertTrue(valid_mark("20"))
        self.assertFalse(valid_mark(21))
        self.assertFalse(valid_mark("x"))
