import unittest
from decimal import Decimal as D

from ..lib.ma_payroll import annual_leave_days, build_gross, declared_days


class TestAbsence(unittest.TestCase):
    def test_absence_withheld_before_seniority(self):
        # 3 days of unpaid leave on a 44 h week: 22.04 h at 8 000 / 191 = 41.8848 per hour.
        g = build_gross(D("8000"), D("0.10"), absence_hours=D("22.04"))
        self.assertEqual(g.absence, D("923.14"))
        self.assertEqual(g.seniority, D("707.69"))  # 10 % of 7 076.86
        self.assertEqual(g.gross, D("7784.55"))

    def test_absence_capped_at_base(self):
        g = build_gross(D("3000"), absence_hours=300, bonuses=D("100"))
        self.assertEqual(g.absence, D("3000.00"))
        self.assertEqual(g.gross, D("100.00"))

    def test_declared_days(self):
        self.assertEqual(declared_days(0), 26)
        self.assertEqual(declared_days(D("22.04")), 23)
        self.assertEqual(declared_days(3), 26)  # under half a day
        self.assertEqual(declared_days(4), 25)
        self.assertEqual(declared_days(500), 0)


class TestAnnualLeave(unittest.TestCase):
    def test_entitlement(self):
        self.assertEqual(annual_leave_days(0), D("18.0"))
        self.assertEqual(annual_leave_days(4), D("18.0"))
        self.assertEqual(annual_leave_days(5), D("19.5"))
        self.assertEqual(annual_leave_days(12), D("21.0"))
        self.assertEqual(annual_leave_days(40), D("30"))
        self.assertEqual(annual_leave_days(0, minor=True), D("24"))
