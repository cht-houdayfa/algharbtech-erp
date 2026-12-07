import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.ma_payroll import build_gross, seniority_rate, seniority_years


class TestSeniority(unittest.TestCase):
    def test_years(self):
        self.assertEqual(seniority_years(date(2021, 12, 1), date(2026, 11, 30)), 4)
        self.assertEqual(seniority_years(date(2021, 12, 1), date(2026, 12, 1)), 5)
        self.assertEqual(seniority_years(None, date(2026, 12, 1)), 0)
        self.assertEqual(seniority_years(date(2027, 1, 1), date(2026, 12, 1)), 0)

    def test_bands(self):
        expected = {0: "0", 1: "0", 2: "0.05", 4: "0.05", 5: "0.10", 11: "0.10", 12: "0.15",
                    19: "0.15", 20: "0.20", 24: "0.20", 25: "0.25", 40: "0.25"}
        for years, rate in expected.items():
            self.assertEqual(seniority_rate(years), D(rate), years)


class TestGross(unittest.TestCase):
    def test_base_only(self):
        g = build_gross(D("8000"))
        self.assertEqual((g.overtime, g.seniority, g.gross), (D("0.00"), D("0.00"), D("8000.00")))
        self.assertEqual(g.hourly_rate, D("41.88"))

    def test_overtime_and_seniority(self):
        # 8 000 / 191 = 41.8848 per hour; 10 h at +25 %, 4 h at +50 %, 2 h at +100 %.
        g = build_gross(D("8000"), D("0.10"), {"25": 10, "50": 4, "100": 2}, bonuses=D("500"))
        self.assertEqual(g.overtime, D("942.41"))  # 41.8848 x (12.5 + 6 + 4)
        self.assertEqual(g.seniority, D("894.24"))  # 10 % of (8 000 + 942.41)
        self.assertEqual(g.bonuses, D("500.00"))
        self.assertEqual(g.gross, D("10336.65"))


if __name__ == "__main__":
    unittest.main()
