import unittest
from datetime import date

from ..lib.ma_calendar import NAMES, has_breaks, official_calendar


class TestMoroccanCalendar(unittest.TestCase):
    def test_school_year_2026_2027(self):
        rows = official_calendar(date(2026, 9, 1), date(2027, 6, 30))
        keys = [r["key"] for r in rows]
        self.assertEqual([r["key"] for r in rows if r["kind"] == "public"][:3], ["unity", "green_march", "independence"])  # 31 Oct, 6 Nov, 18 Nov 2026
        self.assertNotIn("throne", keys)  # 30 July: after the school year
        breaks = [r for r in rows if r["kind"] == "vacation"]
        self.assertEqual([(b["date_from"], b["date_to"]) for b in breaks][0], (date(2026, 10, 18), date(2026, 10, 25)))
        self.assertEqual(len(breaks), 5)
        fitr = next(r for r in rows if r["key"] == "eid_fitr")
        self.assertTrue(fitr["estimated"])
        self.assertTrue(all(r["key"] in NAMES for r in rows))
        self.assertTrue(has_breaks(date(2026, 9, 1)))

    def test_unknown_year_gets_fixed_holidays_only(self):
        rows = official_calendar(date(2030, 9, 1), date(2031, 6, 30))
        self.assertFalse(has_breaks(date(2030, 9, 1)))
        self.assertEqual({r["kind"] for r in rows}, {"public"})
        self.assertIn("yennayer", [r["key"] for r in rows])
        self.assertFalse(any(r["estimated"] for r in rows))

    def test_unity_day_only_from_2025(self):
        self.assertNotIn("unity", [r["key"] for r in official_calendar(date(2024, 9, 1), date(2024, 12, 31))])


if __name__ == "__main__":
    unittest.main()
