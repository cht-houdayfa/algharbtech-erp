import unittest
from decimal import Decimal as D

from ..lib.ma_payroll import allowance_cap, allowance_split, compute_payslip, contribution, installment_due, loan_ceiling, \
    monthly_installment


class TestAllowances(unittest.TestCase):
    def test_monthly_cap(self):
        self.assertEqual(allowance_split(400, allowance_cap(500, False, 26)), (D("400.00"), D("0.00")))
        self.assertEqual(allowance_split(650, allowance_cap(500, False, 26)), (D("500.00"), D("150.00")))

    def test_per_day_cap(self):
        # meal vouchers 22 days at 45: IR cap 40 a day, CNSS cap 30 a day
        self.assertEqual(allowance_cap(40, True, 22), D("880"))
        self.assertEqual(allowance_split(990, allowance_cap(40, True, 22)), (D("880.00"), D("110.00")))
        self.assertEqual(allowance_split(990, allowance_cap(30, True, 22)), (D("660.00"), D("330.00")))

    def test_no_cap(self):
        self.assertEqual(allowance_cap(None, True, 22), None)
        self.assertEqual(allowance_split(1234.5, None), (D("1234.50"), D("0.00")))


class TestDeductions(unittest.TestCase):
    def test_contribution(self):
        self.assertEqual(contribution(10000, 0.06), D("600.00"))
        self.assertEqual(contribution(None, 0.06), D("0.00"))

    def test_installment(self):
        self.assertEqual(installment_due(1000, 2500), D("1000.00"))
        self.assertEqual(installment_due(1000, 400), D("400.00"))
        self.assertEqual(loan_ceiling(6005.55), D("600.55"))  # art. 386: a tenth, rounded down
        self.assertEqual(loan_ceiling(0), D("0.00"))
        self.assertEqual(monthly_installment(2000, 3), D("666.67"))
        self.assertEqual(installment_due(1000, -5), D("0.00"))

    def test_social_base_and_deductible(self):
        plain = compute_payslip(10000, year=2026)
        p = compute_payslip(10000, social_base=10330, deductible=600, year=2026)
        self.assertEqual(p.amo_employee, D("233.46"))  # 2.26 % of 10 330
        self.assertEqual(p.cnss_employee, plain.cnss_employee)  # capped at 6 000 either way
        self.assertEqual(p.frais_pro, plain.frais_pro)  # on the IR gross only
        # RNI = 10 000 - 2 500 - 268.80 - 233.46 - 600 = 6 397.74 ; IR = 20 % - 833.33
        self.assertEqual(p.net_taxable, D("6397.74"))
        self.assertEqual(p.ir, D("446.22"))
        self.assertEqual(p.net, D("10000") - p.cnss_employee - p.amo_employee - p.ir)
        self.assertEqual(p.employer_amo, D("424.56"))  # 4.11 % of 10 330


if __name__ == "__main__":
    unittest.main()
