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

    def test_gap(self):
        self.assertEqual(bp.gap_minutes(7.5, 7 * 60 + 45), 15)
        self.assertEqual(bp.gap_minutes(17.0, 16 * 60 + 55), -5)
        self.assertIsNone(bp.gap_minutes(None, 400))
        self.assertIsNone(bp.gap_minutes(7.5, None))
        self.assertTrue(bp.is_late(10))
        self.assertFalse(bp.is_late(9))
        self.assertFalse(bp.is_late(-20))
        self.assertFalse(bp.is_late(None))

    def test_skip_deadline(self):
        end = bp.skip_deadline(date(2026, 12, 21), 7.0, 30, "UTC")
        self.assertEqual(end, datetime(2026, 12, 21, 6, 30))
        self.assertEqual(bp.skip_deadline(date(2026, 12, 21), 0, 30, "UTC"), datetime(2026, 12, 22, 0, 0))

    def test_eta(self):
        # Calibrated: the stop at 07:40 planned, 5 minutes late, it is 07:30 -> 15 min.
        self.assertEqual(bp.eta_minutes(450, 460, 5, True, 3000, 30), 15)
        # Not calibrated yet: 3 km at the town speed (18 km/h) -> 10 min.
        self.assertEqual(bp.eta_minutes(450, 460, 0, False, 3000, 5), 10)
        self.assertEqual(bp.eta_minutes(450, 470, 0, False, 3000, 36), 20)  # close but early: not before its time
        self.assertEqual(bp.eta_minutes(450, None, 0, False, 3000, 36), 5)  # faster on the boulevard
        self.assertEqual(bp.eta_minutes(480, 460, 0, False, 3000, 5), 10)  # late: the distance tells
        self.assertEqual(bp.eta_minutes(450, 460), 10)  # timetable only
        self.assertEqual(bp.eta_minutes(470, 460, 0, True), 0)  # late: never below 0
        self.assertIsNone(bp.eta_minutes(450))


if __name__ == "__main__":
    unittest.main()
