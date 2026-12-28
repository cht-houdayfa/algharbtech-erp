# Pure engine tests: python3 -m unittest discover -s addons/algharb_attendance_ma/tests -t . -p "test_ma_*.py"
import datetime
import importlib.util
import pathlib
import unittest

_spec = importlib.util.spec_from_file_location(
    "ma_attendance", pathlib.Path(__file__).resolve().parents[1] / "lib" / "ma_attendance.py")
att = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(att)

D = datetime.date(2026, 12, 28)  # a Monday
OFFICE = {"start": 8.5, "end": 17.5, "break": 60, "grace": 10, "days": {0, 1, 2, 3, 4}}
NIGHT = {"start": 22.0, "end": 6.0, "break": 0, "grace": 10, "days": {0, 1, 2, 3, 4}}


def at(hour, minute=0, day=D, way=""):
    return (datetime.datetime.combine(day, datetime.time(hour, minute)), way)


class TestParse(unittest.TestCase):
    def test_device_export(self):
        punches, errors = att.parse_punches([
            ["AC-No.", "Time", "State"],
            ["0012", "28/12/2026 08:31:05", "C/In"],
            ["12.0", "28/12/2026 17:35", "C/Out"],
            ["", "28/12/2026 17:35", ""],
            ["7", "yesterday", ""],
        ])
        self.assertEqual([(p["code"], p["direction"]) for p in punches], [("12", "in"), ("12", "out")])
        self.assertEqual(punches[0]["at"], datetime.datetime(2026, 12, 28, 8, 31, 5))
        self.assertEqual([(e["line"], e["error"]) for e in errors], [(4, "code"), (5, "datetime")])

    def test_arabic_headers_with_separate_date_and_time(self):
        punches, errors = att.parse_punches([["رقم الموظف", "التاريخ", "الوقت"], ["A-7", "2026-12-28", "09:00"]])
        self.assertEqual((punches[0]["code"], punches[0]["at"].hour, errors), ("A-7", 9, []))

    def test_missing_columns(self):
        with self.assertRaises(ValueError):
            att.parse_punches([["name", "time"], ["x", "28/12/2026 08:00"]])


class TestPosition(unittest.TestCase):
    SITES = [{"id": 1, "lat": 33.5950, "lon": -7.6280, "radius": 100}]

    def test_inside_outside_and_vague(self):
        self.assertEqual(att.check_position(self.SITES, 33.5953, -7.6280, 20)[0], "")
        error, _site, away = att.check_position(self.SITES, 33.6000, -7.6280, 20)
        self.assertEqual(error, "outside")
        self.assertAlmostEqual(away, 556, delta=5)
        self.assertEqual(att.check_position(self.SITES, 33.5950, -7.6280, 500)[0], "accuracy")
        self.assertEqual(att.check_position([], 33.5950, -7.6280, 5)[0], "no_site")
        self.assertEqual(att.check_position(self.SITES, "x", -7.6, 5)[0], "position")
        self.assertEqual(att.check_position(self.SITES, 33.5950, -7.6280, float("nan"))[0], "position")


class TestDays(unittest.TestCase):
    def test_a_normal_day_without_punching_lunch(self):
        day = att.day_sheet(D, [at(8, 30), at(17, 30)], OFFICE)
        self.assertEqual((day["status"], day["worked"], day["late"], day["early"], day["extra"]), ("present", 480, 0, 0, 0))

    def test_lunch_punched(self):
        day = att.day_sheet(D, [at(8, 30), at(12, 30), at(13, 30), at(18, 30)], OFFICE)
        self.assertEqual((day["worked"], day["extra"]), (540, 60))

    def test_late_beyond_the_grace_and_left_early(self):
        day = att.day_sheet(D, [at(8, 55), at(17, 0)], OFFICE)
        self.assertEqual((day["late"], day["early"]), (25, 30))
        self.assertEqual(att.day_sheet(D, [at(8, 38), at(17, 30)], OFFICE)["late"], 0)

    def test_missing_punch_is_never_invented(self):
        day = att.day_sheet(D, [at(8, 30)], OFFICE)
        self.assertEqual((day["status"], day["worked"], day["missing"], day["last_out"]), ("incomplete", 0, 1, None))

    def test_still_at_work_is_not_a_missing_punch(self):
        self.assertEqual(att.day_sheet(D, [at(8, 30)], OFFICE, closed=False)["status"], "present")

    def test_double_tap_counts_once(self):
        day = att.day_sheet(D, [at(8, 30), (at(8, 30)[0] + datetime.timedelta(seconds=20), ""), at(17, 30)], OFFICE)
        self.assertEqual(day["status"], "present")

    def test_out_without_in(self):
        self.assertEqual(att.pairs([at(17, 0, way="out")]), [(None, at(17)[0])])

    def test_absent_rest_holiday_and_not_yet(self):
        self.assertEqual(att.day_sheet(D, [], OFFICE)["status"], "absent")
        self.assertEqual(att.day_sheet(D, [], OFFICE, closed=False)["status"], "expected")
        self.assertEqual(att.day_sheet(D + datetime.timedelta(days=5), [], OFFICE)["status"], "off")
        self.assertEqual(att.day_sheet(D, [], OFFICE, off="holiday")["status"], "holiday")
        self.assertEqual(att.day_sheet(D, [], None)["status"], "off")

    def test_night_shift_stays_on_its_first_day(self):
        tomorrow = D + datetime.timedelta(days=1)
        self.assertEqual(att.work_day(at(22, 0)[0], 22.0), D)
        self.assertEqual(att.work_day(at(6, 5, tomorrow)[0], 22.0), D)
        day = att.day_sheet(D, [at(22, 0), at(6, 0, tomorrow)], NIGHT)
        self.assertEqual((day["status"], day["worked"], day["late"]), ("present", 480, 0))


if __name__ == "__main__":
    unittest.main()
