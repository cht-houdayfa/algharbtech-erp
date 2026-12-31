"""Run without Odoo: python3 -m unittest discover -s addons/algharb_attendance_ma/tests -t . -p "test_ma_*.py"."""
import unittest

from addons.algharb_attendance_ma.lib.ma_codes import plan_codes

EMPLOYEES = {1: "Sara Alami", 2: "Karim Idrissi", 3: "Sara Alami", 4: "Amina Tazi"}
HEADER = ["رقم الموظف", "الاسم", "القسم", "الرقم في الجهاز"]


class TestCodes(unittest.TestCase):
    def test_fill_keep_and_leave_blank(self):
        plan = plan_codes([HEADER, ["1", "", "", "0012"], ["2.0", "", "", "7"], ["4", "", "", ""]], EMPLOYEES, {"7": 2})
        self.assertEqual(plan, {"changes": [(1, "12")], "unchanged": 1, "errors": []})

    def test_by_name_only_when_one_has_it(self):
        rows = [["Nom", "Badge"], ["amina  tazi", "5"], ["Sara Alami", "6"], ["Nobody", "8"]]
        plan = plan_codes(rows, EMPLOYEES, {})
        self.assertEqual(plan["changes"], [(4, "5")])
        self.assertEqual(plan["errors"], [{"line": 3, "error": "ambiguous_name"}, {"line": 4, "error": "unknown_employee"}])

    def test_numbers_exchanged_or_already_taken(self):
        swap = plan_codes([HEADER, ["1", "", "", "20"], ["2", "", "", "10"]], EMPLOYEES, {"10": 1, "20": 2})
        self.assertEqual(sorted(swap["changes"]), [(1, "20"), (2, "10")])
        taken = plan_codes([HEADER, ["1", "", "", "20"]], EMPLOYEES, {"20": 2})
        self.assertEqual((taken["changes"], taken["errors"]), ([], [{"line": 2, "error": "number_taken"}]))
        # The owner was to move too but could not: then neither moves.
        chain = plan_codes([HEADER, ["1", "", "", "20"], ["2", "", "", "30"]], EMPLOYEES, {"20": 2, "30": 4})
        self.assertEqual(chain["changes"], [])

    def test_twice_in_the_file(self):
        plan = plan_codes([HEADER, ["1", "", "", "5"], ["1", "", "", "6"], ["2", "", "", "5"]], EMPLOYEES, {})
        self.assertEqual(plan["changes"], [(1, "5")])
        self.assertEqual([e["error"] for e in plan["errors"]], ["employee_twice", "number_twice"])

    def test_unreadable_file(self):
        with self.assertRaisesRegex(ValueError, "columns"):
            plan_codes([["a", "b"], ["1", "2"]], EMPLOYEES, {})
        with self.assertRaisesRegex(ValueError, "empty"):
            plan_codes([HEADER], EMPLOYEES, {})
