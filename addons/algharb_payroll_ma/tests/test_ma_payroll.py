import unittest
from decimal import Decimal as D

from ..lib.ma_payroll import compute_payslip, ir_monthly


class TestIrMonthly(unittest.TestCase):
    def test_exempt_bracket(self):
        self.assertEqual(ir_monthly(D("3000")), D("0"))

    def test_top_bracket(self):
        # 20 000 * 37% - 2 283.33
        self.assertEqual(ir_monthly(D("20000")), D("5116.67"))

    def test_family_deduction_capped_at_six(self):
        base = ir_monthly(D("20000"))
        self.assertEqual(ir_monthly(D("20000"), dependents=10), base - D("300"))

    def test_family_deduction_never_negative(self):
        self.assertEqual(ir_monthly(D("3400"), dependents=6), D("0"))


class TestPayslip(unittest.TestCase):
    def test_smig_level_salary_has_no_ir(self):
        p = compute_payslip(3500)
        self.assertEqual(p.cnss_employee, D("156.80"))
        self.assertEqual(p.amo_employee, D("79.10"))
        self.assertEqual(p.ir, D("0.00"))
        self.assertEqual(p.net, D("3264.10"))

    def test_cnss_is_capped_amo_is_not(self):
        p = compute_payslip(10000)
        self.assertEqual(p.cnss_employee, D("268.80"))
        self.assertEqual(p.amo_employee, D("226.00"))
        # brut annuel 120 000 > 78 000 => 25%, plafond 2 916.67
        self.assertEqual(p.frais_pro, D("2500.00"))
        # RNI = 10 000 - 2 500 - 268.80 - 226 = 7 005.20 ; IR = 30% - 1 500
        self.assertEqual(p.net_taxable, D("7005.20"))
        self.assertEqual(p.ir, D("601.56"))

    def test_employer_charges(self):
        p = compute_payslip(10000)
        # 6 000 * 8.98% + 10 000 * (4.11 + 6.40 + 1.60)%
        self.assertEqual(p.employer_charges, D("1749.80"))


if __name__ == "__main__":
    unittest.main()


class TestEmployerBreakdown(unittest.TestCase):
    def test_parts_add_up(self):
        p = compute_payslip(10000)
        self.assertEqual(p.employer_cnss, D("538.80"))  # capped at 6 000
        self.assertEqual(
            p.employer_charges,
            p.employer_cnss + p.employer_amo + p.employer_family + p.employer_tfp,
        )
