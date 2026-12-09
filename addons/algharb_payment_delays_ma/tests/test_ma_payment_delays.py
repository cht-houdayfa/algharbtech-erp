import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.payment_delays import (
    PaymentDelayError, filing_deadline, fine_rate, legal_due_date, months_late, quarter_dates, situation,
)

RATE = D("0.0225")


class TestTerms(unittest.TestCase):
    def test_default_and_cap(self):
        self.assertEqual(legal_due_date(date(2026, 1, 10)), date(2026, 3, 11))
        self.assertEqual(legal_due_date(date(2026, 1, 10), date(2026, 2, 9)), date(2026, 2, 9))
        self.assertEqual(legal_due_date(date(2026, 1, 10), date(2026, 12, 31)), date(2026, 5, 10))
        self.assertEqual(legal_due_date(date(2026, 1, 10), date(2026, 1, 10)), date(2026, 1, 10))
        with self.assertRaises(PaymentDelayError):
            legal_due_date(None)

    def test_months_late_counts_started_months(self):
        self.assertEqual(months_late(date(2026, 1, 31), date(2026, 1, 31)), 0)
        self.assertEqual(months_late(date(2026, 1, 31), date(2026, 2, 1)), 1)
        self.assertEqual(months_late(date(2026, 1, 31), date(2026, 2, 28)), 1)
        self.assertEqual(months_late(date(2026, 1, 31), date(2026, 3, 1)), 2)
        self.assertEqual(months_late(date(2026, 3, 15), date(2026, 6, 15)), 3)
        self.assertEqual(months_late(date(2026, 3, 15), date(2026, 6, 16)), 4)

    def test_fine_rate(self):
        self.assertEqual(fine_rate(0, RATE), 0)
        self.assertEqual(fine_rate(1, RATE), D("0.0225"))
        self.assertEqual(fine_rate(3, RATE), D("0.0395"))

    def test_quarters(self):
        self.assertEqual(quarter_dates(2026, 1), (date(2026, 1, 1), date(2026, 3, 31)))
        self.assertEqual(quarter_dates(2026, 4), (date(2026, 10, 1), date(2026, 12, 31)))
        self.assertEqual(filing_deadline(date(2026, 3, 31)), date(2026, 4, 30))
        self.assertEqual(filing_deadline(date(2026, 12, 31)), date(2027, 1, 31))
        with self.assertRaises(PaymentDelayError):
            quarter_dates(2026, 5)


class TestSituation(unittest.TestCase):
    Q3 = (date(2026, 7, 1), date(2026, 9, 30))

    def test_paid_in_term_is_out_of_scope(self):
        s = situation(date(2026, 6, 1), date(2026, 7, 31), 12000, [(date(2026, 7, 20), 12000)], *self.Q3, RATE)
        self.assertEqual(s.paid_in_term, D("12000.00"))
        self.assertFalse(s.in_scope)
        self.assertEqual(s.fine_total, 0)

    def test_paid_late_in_quarter(self):
        # Due 31 July, paid 15 September: 2 months -> 2.25 % + 0.85 % = 3.10 %
        s = situation(date(2026, 6, 1), date(2026, 7, 31), 24000, [(date(2026, 9, 15), 24000)], *self.Q3, RATE)
        self.assertTrue(s.in_scope)
        self.assertEqual(s.paid_late, D("24000.00"))
        self.assertEqual(s.months_late, 2)
        self.assertEqual(s.fine_total, D("744.00"))

    def test_partly_paid_and_unpaid_at_quarter_end(self):
        s = situation(date(2026, 5, 1), date(2026, 6, 30), 30000,
                      [(date(2026, 6, 20), 10000), (date(2026, 8, 10), 5000), (date(2026, 10, 5), 15000)], *self.Q3, RATE)
        self.assertEqual(s.paid_in_term, D("10000.00"))
        self.assertEqual(s.paid_late, D("5000.00"))  # 2 months: 155.00
        self.assertEqual(s.unpaid, D("15000.00"))  # paid after the quarter; 3 months at 30 Sept: 592.50
        self.assertEqual(s.months_late, 3)
        self.assertEqual(s.fine_total, D("747.50"))

    def test_overdue_unpaid_from_an_earlier_quarter(self):
        s = situation(date(2026, 1, 1), date(2026, 3, 2), 50000, [(date(2026, 4, 20), 20000)], *self.Q3, RATE)
        self.assertEqual(s.paid_late_before, D("20000.00"))
        self.assertEqual(s.paid_late, 0)
        self.assertTrue(s.in_scope)  # still 30,000 unpaid
        # 20,000 x 3.10 % (2 months) + 30,000 x (2.25 % + 6 x 0.85 %) (7 months)
        self.assertEqual(s.fine_total, D("2825.00"))

    def test_not_yet_due(self):
        s = situation(date(2026, 9, 1), date(2026, 10, 31), 8000, [], *self.Q3, RATE)
        self.assertEqual(s.unpaid, D("8000.00"))
        self.assertFalse(s.in_scope)

    def test_small_old_invoice_is_exempt(self):
        s = situation(date(2024, 11, 1), date(2024, 12, 31), 9000, [], *self.Q3, RATE)
        self.assertTrue(s.exempt)
        self.assertFalse(s.in_scope)
        self.assertEqual(s.fine_total, 0)
        big = situation(date(2024, 11, 1), date(2024, 12, 31), 10001, [], *self.Q3, RATE)
        self.assertTrue(big.in_scope)

    def test_overpayment_is_capped(self):
        s = situation(date(2026, 6, 1), date(2026, 7, 31), 1000, [(date(2026, 8, 5), 1500)], *self.Q3, RATE)
        self.assertEqual(s.paid_late, D("1000.00"))
        self.assertEqual(s.unpaid, 0)


if __name__ == "__main__":
    unittest.main()
