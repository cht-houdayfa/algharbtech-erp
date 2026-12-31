import datetime
import importlib.util
import pathlib
import unittest

_spec = importlib.util.spec_from_file_location(
    "ma_overtime", pathlib.Path(__file__).resolve().parents[1] / "lib" / "ma_overtime.py")
ma_overtime = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ma_overtime)
overtime_split = ma_overtime.overtime_split

MONDAY = datetime.date(2027, 1, 4)
sunday = lambda day: day.weekday() == 6


class TestOvertimeSplit(unittest.TestCase):
    def split(self, day, hour_from, hour_to):
        hours = overtime_split(day, hour_from, hour_to, sunday)
        return hours["25"], hours["50"], hours["100"]

    def test_working_day(self):
        self.assertEqual(self.split(MONDAY, 17.5, 20), (2.5, 0, 0))
        self.assertEqual(self.split(MONDAY, 20, 23), (1, 2, 0))
        self.assertEqual(self.split(MONDAY, 4, 7), (1, 2, 0))

    def test_rest_day(self):
        sunday_date = MONDAY + datetime.timedelta(days=6)
        self.assertEqual(self.split(sunday_date, 9, 13), (0, 4, 0))
        self.assertEqual(self.split(sunday_date, 19, 22), (0, 2, 1))

    def test_over_midnight_into_the_rest_day(self):
        saturday = MONDAY + datetime.timedelta(days=5)
        self.assertEqual(self.split(saturday, 22, 2), (0, 2, 2))
        self.assertEqual(self.split(saturday, 20, 0), (1, 3, 0))
