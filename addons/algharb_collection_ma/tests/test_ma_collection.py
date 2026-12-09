import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.collection import (CollectionError, ageing, bucket, check_level_days, customer_level, net_overdue, next_level,
                              promise_is_valid)

TODAY = date(2026, 12, 9)


class TestAgeing(unittest.TestCase):
    def test_buckets(self):
        self.assertEqual([bucket(d) for d in (-3, 0, 1, 30, 31, 60, 61, 90, 91)],
                         ["current", "current", "d1_30", "d1_30", "d31_60", "d31_60", "d61_90", "d61_90", "d90_plus"])

    def test_ageing(self):
        a = ageing([(date(2026, 12, 31), 1000), (date(2026, 12, 1), 250.5), (date(2026, 8, 1), 4000), (None, 100)], TODAY)
        self.assertEqual(a.total, D("5350.5"))
        self.assertEqual(a.overdue, D("4250.5"))
        self.assertEqual(a.oldest_days, 130)
        self.assertEqual(a.buckets["current"], D("1100"))
        self.assertEqual(a.buckets["d1_30"], D("250.5"))
        self.assertEqual(a.buckets["d90_plus"], D("4000"))


class TestLevels(unittest.TestCase):
    def test_levels_follow_days(self):
        self.assertIsNone(next_level(0, 0))
        self.assertIsNone(next_level(6, 0))
        self.assertEqual(next_level(7, 0), 1)
        self.assertEqual(next_level(45, 0), 1)  # one step at a time
        self.assertEqual(next_level(45, 1), 2)
        self.assertIsNone(next_level(45, 2))
        self.assertEqual(next_level(60, 2), 3)
        self.assertIsNone(next_level(400, 3))

    def test_gap_and_promise(self):
        self.assertIsNone(next_level(40, 1, last_reminder=date(2026, 12, 5), today=TODAY))
        self.assertEqual(next_level(40, 1, last_reminder=date(2026, 12, 2), today=TODAY), 2)
        self.assertIsNone(next_level(40, 1, today=TODAY, promise=date(2026, 12, 15)))
        self.assertEqual(next_level(40, 1, today=TODAY, promise=date(2026, 12, 1)), 2)  # broken promise

    def test_custom_days(self):
        self.assertEqual(next_level(3, 0, level_days=(1, 15, 45)), 1)
        for bad in ((0, 15, 45), (10, 10, 45), (5, 30)):
            with self.assertRaises(CollectionError):
                check_level_days(bad)

    def test_promise(self):
        self.assertTrue(promise_is_valid(date(2026, 12, 20), TODAY))
        self.assertFalse(promise_is_valid(date(2026, 12, 1), TODAY))
        self.assertFalse(promise_is_valid(date(2027, 6, 1), TODAY))


class TestCredits(unittest.TestCase):
    def test_net_overdue(self):
        self.assertEqual(net_overdue(1500, 400), D("1100"))
        self.assertEqual(net_overdue(1500, 2000), D("0"))
        self.assertEqual(net_overdue("99.99", 0), D("99.99"))

    def test_customer_level(self):
        self.assertEqual(customer_level([None, 1, 2], 1500), 2)
        self.assertEqual(customer_level([1, None], 1500, 400), 1)
        self.assertIsNone(customer_level([1, 2], 1500, 1500))  # a credit note covers it all
        self.assertIsNone(customer_level([None, None], 1500))
        self.assertIsNone(customer_level([], 0))


if __name__ == "__main__":
    unittest.main()
