# Pure engine tests: python3 -m unittest discover -s addons/algharb_requests_ma/tests -t . -p "test_ma_*.py"
import datetime
import importlib.util
import pathlib
import unittest

_spec = importlib.util.spec_from_file_location(
    "ma_leave", pathlib.Path(__file__).resolve().parents[1] / "lib" / "ma_leave.py")
ma_leave = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ma_leave)
accrual_start, accrued = ma_leave.accrual_start, ma_leave.accrued
add_months, months_completed = ma_leave.add_months, ma_leave.months_completed

D = datetime.date


class TestLeaveRules(unittest.TestCase):
    def test_months_completed(self):
        self.assertEqual(months_completed(D(2026, 1, 1), D(2026, 1, 1)), 0)
        self.assertEqual(months_completed(D(2026, 1, 15), D(2026, 2, 14)), 0)
        self.assertEqual(months_completed(D(2026, 1, 15), D(2026, 2, 15)), 1)
        self.assertEqual(months_completed(D(2026, 1, 31), D(2026, 2, 28)), 1)
        self.assertEqual(add_months(D(2026, 1, 31), 1), D(2026, 2, 28))

    def test_accrual_start(self):
        today = D(2026, 12, 28)
        self.assertIsNone(accrual_start(False, False, today))
        self.assertEqual(accrual_start(D(2010, 5, 1), False, today), D(2025, 1, 1))
        self.assertEqual(accrual_start(D(2026, 3, 1), False, today), D(2026, 3, 1))
        self.assertEqual(accrual_start(D(2010, 5, 1), D(2026, 7, 1), today), D(2026, 7, 1))

    def test_accrued(self):
        self.assertEqual(accrued(D(2026, 1, 1), D(2027, 1, 1), lambda day: 18), 18.0)
        self.assertEqual(accrued(D(2026, 1, 1), D(2026, 7, 1), lambda day: 18), 9.0)
        # A seniority step in the middle of the period counts from then on.
        self.assertEqual(accrued(D(2026, 1, 1), D(2027, 1, 1), lambda day: 18 if day < D(2026, 7, 1) else 19.5), 18.88)
