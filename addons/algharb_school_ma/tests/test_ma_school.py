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


class TestYearEndHelpers(unittest.TestCase):
    def test_yearly_average(self):
        from ..lib.school import yearly_average
        self.assertEqual(yearly_average(D("12.50"), D("13.25")), D("12.88"))
        self.assertEqual(yearly_average(None, 9), D("9.00"))
        self.assertIsNone(yearly_average(None, None))

    def test_proposed_decision(self):
        from ..lib.school import proposed_decision
        self.assertEqual(proposed_decision(D("10.00"), 10, True), "promoted")
        self.assertEqual(proposed_decision(D("9.99"), 10, True), "repeat")
        self.assertEqual(proposed_decision(15, 10, False), "graduated")
        self.assertEqual(proposed_decision(11, 12, False), "repeat")
        self.assertIsNone(proposed_decision(None, 10, True))

    def test_pick_class(self):
        from ..lib.school import class_suffix, pick_class
        self.assertEqual(class_suffix("CE1-A"), "A")
        self.assertEqual(class_suffix("2AC 3"), "3")
        self.assertEqual(class_suffix("CP"), "")
        classes = [(1, "CE2-A", 0), (2, "CE2-B", 3), (3, "CE2-C", 8)]
        self.assertEqual(pick_class("CE1-B", classes), 2)
        self.assertEqual(pick_class("CE1-A", classes), 3)  # A is full: the class with most seats
        self.assertEqual(pick_class("CE1", classes), 3)
        self.assertIsNone(pick_class("CE1-A", [(1, "CE2-A", 0)]))
