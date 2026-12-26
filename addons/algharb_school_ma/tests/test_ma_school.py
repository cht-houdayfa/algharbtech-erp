import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.school import mention, ranks, subject_average, valid_mark, weighted_average
from ..lib.school import paid_share, rate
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
        self.assertIsNone(proposed_decision(15, 10, None))  # next level not set: no departure proposed
        self.assertEqual(proposed_decision(8, 10, None), "repeat")

    def test_decision_fits(self):
        from ..lib.school import decision_fits
        for has_next, promoted, graduated in ((True, True, False), (False, False, True), (None, False, False)):
            self.assertEqual(decision_fits("promoted", has_next), promoted)
            self.assertEqual(decision_fits("graduated", has_next), graduated)
            self.assertTrue(decision_fits("repeat", has_next) and decision_fits("left", has_next))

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


class TestTimetableHelpers(unittest.TestCase):
    def test_parse_and_format(self):
        from ..lib.school import format_time, parse_time
        self.assertEqual(parse_time("08:30"), 8.5)
        self.assertEqual(parse_time("8h30"), 8.5)
        self.assertEqual(parse_time("14.05"), 14 + 5 / 60)
        self.assertEqual(parse_time(10), 10.0)
        for bad in ("", "25:00", "8:75", "abc", None, True, -1):
            self.assertIsNone(parse_time(bad), bad)
        self.assertEqual(format_time(8.5), "08:30")
        self.assertEqual(format_time(parse_time("14:05")), "14:05")

    def test_lessons_and_clashes(self):
        from ..lib.school import clashes, overlaps, valid_lesson
        self.assertTrue(valid_lesson(8, 9))
        self.assertFalse(valid_lesson(9, 8))
        self.assertFalse(valid_lesson(6, 8))  # before the school day
        self.assertFalse(valid_lesson(8, 8.1))  # under a quarter of an hour
        self.assertFalse(valid_lesson(8, 13))  # over four hours
        self.assertTrue(overlaps(8, 10, 9, 11))
        self.assertFalse(overlaps(8, 9, 9, 10))  # back to back
        week = [("0", 8, 9, "a"), ("0", 9, 10, "b"), ("1", 8, 10, "c")]
        self.assertEqual([c[3] for c in clashes(("0", 8.5, 9.5), week)], ["a", "b"])
        self.assertEqual(clashes(("2", 8, 9), week), [])


class TestAdmissionHelpers(unittest.TestCase):
    def test_phone(self):
        from ..lib.school import normalize_phone
        self.assertEqual(normalize_phone("0612345678"), "06 12 34 56 78")
        self.assertEqual(normalize_phone("+212 6 12-34-56-78"), "06 12 34 56 78")
        self.assertEqual(normalize_phone("00212522000000"), "05 22 00 00 00")
        self.assertEqual(normalize_phone("+33 6 12 34 56 78"), "+33612345678")
        for bad in ("", "12345", "0812345678", "abc", None, "+212 6 12"):
            self.assertIsNone(normalize_phone(bad), bad)

    def test_age(self):
        from ..lib.school import age_on
        self.assertEqual(age_on(date(2021, 9, 2), date(2027, 9, 1)), 5)
        self.assertEqual(age_on(date(2021, 9, 1), date(2027, 9, 1)), 6)
        self.assertIsNone(age_on(None, date(2027, 9, 1)))


class TestDashboardHelpers(unittest.TestCase):
    def test_rate(self):
        self.assertIsNone(rate(3, 0))
        self.assertEqual(rate(1, 3), 33.3)
        self.assertEqual(rate(2, 2), 100.0)

    def test_paid_share(self):
        self.assertEqual(paid_share(1000, 250), 0.75)
        self.assertEqual(paid_share(1000, 0), 1.0)
        self.assertEqual(paid_share(0, 0), 1.0)
        self.assertEqual(paid_share(1000, 1200), 0.0)
