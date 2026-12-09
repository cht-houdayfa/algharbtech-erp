import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.depreciation import DepreciationError, coefficient, fiscal_year_end, non_deductible, schedule


def amounts(lines):
    return [(l.date, l.amount) for l in lines]


class TestCoefficient(unittest.TestCase):
    def test_by_useful_life(self):
        self.assertIsNone(coefficient(2))
        self.assertEqual(coefficient(3), D("1.5"))
        self.assertEqual(coefficient(4), D("1.5"))
        self.assertEqual(coefficient(5), D("2"))
        self.assertEqual(coefficient(6), D("2"))
        self.assertEqual(coefficient(10), D("3"))


class TestStraightLine(unittest.TestCase):
    def test_first_day_of_month_prorata(self):
        # Computer bought 15 July 2026, 5 years: July counts in full, 6/60 the first year.
        lines = schedule(12000, date(2026, 7, 15), 5)
        self.assertEqual(amounts(lines), [
            (date(2026, 12, 31), D("1200.00")), (date(2027, 12, 31), D("2400.00")),
            (date(2028, 12, 31), D("2400.00")), (date(2029, 12, 31), D("2400.00")),
            (date(2030, 12, 31), D("2400.00")), (date(2031, 6, 30), D("1200.00")),
        ])
        self.assertEqual(lines[-1].net, 0)
        self.assertEqual(lines[-1].cumulative, D("12000.00"))

    def test_rounding_lands_on_the_value(self):
        lines = schedule(1000, date(2026, 2, 1), 3)
        self.assertEqual(sum(l.amount for l in lines), D("1000.00"))
        self.assertEqual([l.months for l in lines], [11, 12, 12, 1])

    def test_fiscal_year_not_calendar(self):
        self.assertEqual(fiscal_year_end(date(2026, 7, 1), 6, 30), date(2027, 6, 30))
        lines = schedule(1200, date(2026, 5, 3), 1, fy_end=(6, 30))
        self.assertEqual(amounts(lines), [(date(2026, 6, 30), D("200.00")), (date(2027, 4, 30), D("1000.00"))])

    def test_opening_balance(self):
        # Bought 1 Jan 2024 for 60,000 over 5 years; 24,000 already booked at end of 2025.
        lines = schedule(60000, date(2024, 1, 1), 5, opening=(date(2025, 12, 31), 24000))
        self.assertEqual(amounts(lines), [
            (date(2026, 12, 31), D("12000.00")), (date(2027, 12, 31), D("12000.00")),
            (date(2028, 12, 31), D("12000.00")),
        ])

    def test_opening_balance_under_depreciated_is_spread(self):
        lines = schedule(60000, date(2024, 1, 1), 5, opening=(date(2025, 12, 31), 18000))
        self.assertEqual([l.amount for l in lines], [D("14000.00")] * 3)

    def test_disposal_prorata(self):
        lines = schedule(12000, date(2026, 1, 1), 5, until=date(2027, 3, 20))
        self.assertEqual(amounts(lines), [(date(2026, 12, 31), D("2400.00")), (date(2027, 3, 20), D("600.00"))])

    def test_disposal_on_year_end(self):
        lines = schedule(12000, date(2026, 1, 1), 5, until=date(2026, 12, 31))
        self.assertEqual(amounts(lines), [(date(2026, 12, 31), D("2400.00"))])


class TestDecliningBalance(unittest.TestCase):
    def test_example_coefficient_three(self):
        # 500,000 over 10 years: 10% x 3 = 30% on the net value.
        lines = schedule(500000, date(2026, 1, 1), 10, "degressive")
        self.assertEqual([l.amount for l in lines[:3]], [D("150000.00"), D("105000.00"), D("73500.00")])
        self.assertEqual(sum(l.amount for l in lines), D("500000.00"))
        self.assertEqual(len(lines), 10)

    def test_switch_to_straight_line(self):
        # 5 years, 40%: 4,000 / 2,400 / 1,440 then straight-line on 2,160 over 2 years.
        lines = schedule(10000, date(2026, 1, 1), 5, "degressive")
        self.assertEqual([l.amount for l in lines],
                         [D("4000.00"), D("2400.00"), D("1440.00"), D("1080.00"), D("1080.00")])

    def test_first_year_prorata(self):
        lines = schedule(10000, date(2026, 10, 5), 5, "degressive")
        self.assertEqual(lines[0].amount, D("1000.00"))  # 40% x 3/12
        self.assertEqual(sum(l.amount for l in lines), D("10000.00"))

    def test_refused_under_three_years(self):
        with self.assertRaises(DepreciationError):
            schedule(1000, date(2026, 1, 1), 2, "degressive")


class TestRefusals(unittest.TestCase):
    def test_bad_input(self):
        for kwargs in ({"gross": 0}, {"years": 0}, {"method": "sum_of_years"},
                       {"opening": (date(2025, 1, 1), 100)}, {"opening": (date(2026, 6, 30), 5000)},
                       {"until": date(2025, 1, 1)}):
            args = {"gross": 1000, "start": date(2026, 1, 1), "years": 5, **kwargs}
            with self.assertRaises(DepreciationError):
                schedule(**args)


class TestPassengerCar(unittest.TestCase):
    def test_share_above_cap(self):
        # 600,000 TTC capped at 400,000: one third of each charge is added back.
        self.assertEqual(non_deductible(120000, 600000, 400000), D("40000.00"))
        self.assertEqual(non_deductible(80000, 400000, 400000), D("0.00"))
        self.assertEqual(non_deductible(80000, 600000, 0), D("0.00"))


if __name__ == "__main__":
    unittest.main()
