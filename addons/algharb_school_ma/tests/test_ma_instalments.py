import unittest
from datetime import date

from ..lib.instalments import add_months, cheque_series, months_to_bill, next_number, periods
from ..lib.school import school_months

YEAR = school_months(date(2026, 9, 1), date(2027, 6, 30))


class TestInstalments(unittest.TestCase):
    def test_periods(self):
        self.assertEqual(len(periods(YEAR, "monthly")), 10)
        q = periods(YEAR, "quarterly")
        self.assertEqual([len(p) for p in q], [4, 3, 3])
        self.assertEqual(q[1][0], date(2027, 1, 1))
        self.assertEqual(periods(YEAR, "yearly"), [YEAR])
        self.assertEqual(periods([], "quarterly"), [])

    def test_months_to_bill(self):
        self.assertEqual(months_to_bill(YEAR, "monthly", date(2026, 10, 1)), [date(2026, 10, 1)])
        self.assertEqual(months_to_bill(YEAR, "quarterly", date(2026, 9, 1)), YEAR[:4])
        # A plan chosen in October bills the rest of the first period.
        self.assertEqual(months_to_bill(YEAR, "quarterly", date(2026, 11, 1)), YEAR[2:4])
        self.assertEqual(months_to_bill(YEAR, "yearly", date(2026, 9, 1)), YEAR)
        self.assertEqual(months_to_bill(YEAR, "yearly", date(2027, 8, 1)), [date(2027, 8, 1)])

    def test_cheques(self):
        self.assertEqual(add_months(date(2027, 1, 31), 1), date(2027, 2, 28))
        self.assertEqual(add_months(date(2026, 11, 10), 3), date(2027, 2, 10))
        self.assertEqual(next_number("0012345", 1), "0012346")
        self.assertEqual(next_number("A0999", 2), "A1001")
        self.assertEqual(next_number("CHQ", 1), "CHQ")
        series = cheque_series("4501", date(2026, 9, 10), 4, 3)
        self.assertEqual(series, [("4501", date(2026, 9, 10)), ("4502", date(2026, 12, 10)),
                                  ("4503", date(2027, 3, 10)), ("4504", date(2027, 6, 10))])
        self.assertEqual(len(cheque_series("1", date(2026, 9, 1), 40)), 12)
