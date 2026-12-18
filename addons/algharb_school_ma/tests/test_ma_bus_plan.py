import unittest
from datetime import date, datetime

from ..lib import bus_plan as bp


class TestBusPlan(unittest.TestCase):
    def test_weekdays(self):
        self.assertEqual(bp.weekdays("0245x9"), {0, 2, 4, 5})
        self.assertEqual(bp.days_string([5, "1", 1, 6, 8]), "156")

    def test_pick_trip(self):
        trips = [(1, True, {0, 1, 2, 3, 4, 5}, set()), (2, False, {2, 5}, set()), (3, False, {0, 1, 3, 4}, {7})]
        self.assertEqual(bp.pick_trip(trips, 2, 9), 2)   # Wednesday: the half-day trip for everyone
        self.assertEqual(bp.pick_trip(trips, 0, 7), 3)   # Monday, level 7: its own later trip
        self.assertEqual(bp.pick_trip(trips, 0, 9), 1)   # Monday, another level: the main trip
        self.assertIsNone(bp.pick_trip(trips, 6, 9))      # Sunday
        self.assertIsNone(bp.pick_trip([(1, True, {0}, set())], 1, 9))

    def test_specials_clash(self):
        self.assertTrue(bp.specials_clash(({2}, set()), ({2, 5}, set())))
        self.assertFalse(bp.specials_clash(({2}, set()), ({3}, set())))
        self.assertTrue(bp.specials_clash(({2}, {1, 2}), ({2}, {2})))
        self.assertFalse(bp.specials_clash(({2}, {1}), ({2}, {2})))
        self.assertFalse(bp.specials_clash(({2}, set()), ({2}, {2})))  # the level's own trip wins

    def test_shifted(self):
        self.assertEqual(bp.shifted(17.25, 16.5, 12.0, False), 12.75)
        self.assertEqual(bp.shifted(7.25, 7.0, 0, True), 7.25)
        self.assertIsNone(bp.shifted(7.25, 0, 8.0, False))
        self.assertIsNone(bp.shifted(0, 7.0, 8.0, False))
        self.assertEqual(bp.with_minutes(7.5, 15), 7.75)
        self.assertIsNone(bp.with_minutes(None, 5))

    def test_skip_deadline(self):
        end = bp.skip_deadline(date(2026, 12, 21), 7.0, 30, "UTC")
        self.assertEqual(end, datetime(2026, 12, 21, 6, 30))
        self.assertEqual(bp.skip_deadline(date(2026, 12, 21), 0, 30, "UTC"), datetime(2026, 12, 22, 0, 0))


if __name__ == "__main__":
    unittest.main()
