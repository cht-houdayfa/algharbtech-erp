import unittest
from decimal import Decimal as D

from ..lib.ma_payroll import compute_payslip, ir_monthly


class TestIrMonthly(unittest.TestCase):
    def test_exempt_bracket(self):
        self.assertEqual(ir_monthly(D("3000"), 2026), D("0"))

    def test_top_bracket(self):
        # 20 000 * 37% - 2 283.33
        self.assertEqual(ir_monthly(D("20000"), 2026), D("5116.67"))

    def test_family_deduction_capped_at_six(self):
        base = ir_monthly(D("20000"), 2026)
        self.assertEqual(ir_monthly(D("20000"), 2026, dependents=10), base - D("300"))

    def test_family_deduction_never_negative(self):
        self.assertEqual(ir_monthly(D("3400"), 2026, dependents=6), D("0"))


class TestPayslip(unittest.TestCase):
    def test_smig_level_salary_has_no_ir(self):
        p = compute_payslip(3500, year=2026)
        self.assertEqual(p.cnss_employee, D("156.80"))
        self.assertEqual(p.amo_employee, D("79.10"))
        self.assertEqual(p.ir, D("0.00"))
        self.assertEqual(p.net, D("3264.10"))

    def test_cnss_is_capped_amo_is_not(self):
        p = compute_payslip(10000, year=2026)
        self.assertEqual(p.cnss_employee, D("268.80"))
        self.assertEqual(p.amo_employee, D("226.00"))
        # brut annuel 120 000 > 78 000 => 25%, plafond 2 916.67
        self.assertEqual(p.frais_pro, D("2500.00"))
        # RNI = 10 000 - 2 500 - 268.80 - 226 = 7 005.20 ; IR = 30% - 1 500
        self.assertEqual(p.net_taxable, D("7005.20"))
        self.assertEqual(p.ir, D("601.56"))

    def test_employer_charges(self):
        p = compute_payslip(10000, year=2026)
        # 6 000 * 8.98% + 10 000 * (4.11 + 6.40 + 1.60)%
        self.assertEqual(p.employer_charges, D("1749.80"))


class TestEmployerBreakdown(unittest.TestCase):
    def test_parts_add_up(self):
        p = compute_payslip(10000, year=2026)
        self.assertEqual(p.employer_cnss, D("538.80"))  # capped at 6 000
        self.assertEqual(
            p.employer_charges,
            p.employer_cnss + p.employer_amo + p.employer_family + p.employer_tfp,
        )


class TestFinanceLaw2027(unittest.TestCase):
    """CGI art. 59, 73-I, 74 and 247-XXXXVII as amended by the finance law 60-26 (BO 7568 bis)."""

    # year: ((annual net taxable income, annual tax), ...), each at the edge of a bracket and in the last one.
    SCALES = {
        2026: ((40000, 0), (60000, 2000), (80000, 6000), (100000, 12000), (180000, 39200), (240000, 61400)),
        2027: ((60000, 0), (80000, 2000), (100000, 6000), (180000, 33200), (240000, 55400)),
        2028: ((60000, 0), (100000, 4000), (200000, 29000), (240000, 43800)),
        2029: ((60000, 0), (130000, 7000), (200000, 21000), (240000, 35000)),
        2030: ((60000, 0), (150000, 9000), (200000, 19000), (240000, 31000)),
        2031: ((60000, 0), (150000, 9000), (500000, 79000), (600000, 109000)),
    }

    def test_tax_at_the_bracket_edges(self):
        for year, points in self.SCALES.items():
            for income, tax in points:
                with self.subTest(year=year, income=income):
                    # Monthly amounts are rounded to the centime, so a year may be off by a few centimes.
                    self.assertAlmostEqual(ir_monthly(D(income) / 12, year) * 12, D(tax), delta=D("0.10"))

    def test_permanent_scale_goes_on_after_2031(self):
        self.assertEqual(ir_monthly(D("20000"), 2040), ir_monthly(D("20000"), 2031))

    def test_family_deduction(self):
        base = ir_monthly(D("20000"), 2027)
        self.assertEqual(base - ir_monthly(D("20000"), 2027, dependents=1), D("58.33"))
        self.assertEqual(base - ir_monthly(D("20000"), 2027, dependents=6), D("350.00"))
        self.assertEqual(base - ir_monthly(D("20000"), 2027, dependents=9), D("350.00"))

    def test_professional_expenses(self):
        self.assertEqual(compute_payslip(5000, year=2027).frais_pro, D("2250.00"))  # 45 %
        self.assertEqual(compute_payslip(6500.01, year=2027).frais_pro, D("2916.67"))  # 35 000 a year at most
        self.assertEqual(compute_payslip(20000, year=2027).frais_pro, D("2916.67"))

    def test_payslips_2026_and_2027(self):
        # gross, dependents, IR 2026, IR 2027
        for gross, dependents, before, after in (
            (5000, 2, "0.00", "0.00"), (7000, 2, "48.97", "0.00"), (9000, 2, "322.23", "0.00"),
            # 2027: 12 000 - 2 916.67 - 268.80 - 271.20 = 8 543.33 ; 34 % - 2 333.33 - 1 400 / 12
            (12000, 2, "971.40", "454.73"),
        ):
            with self.subTest(gross=gross):
                self.assertEqual(compute_payslip(gross, dependents, year=2026).ir, D(before))
                self.assertEqual(compute_payslip(gross, dependents, year=2027).ir, D(after))

    def test_contributions_do_not_change(self):
        before, after = compute_payslip(9000, year=2026), compute_payslip(9000, year=2027)
        for name in ("cnss_employee", "amo_employee", "employer_charges"):
            self.assertEqual(getattr(before, name), getattr(after, name))
        self.assertEqual(after.net - before.net, before.ir - after.ir)


if __name__ == "__main__":
    unittest.main()
