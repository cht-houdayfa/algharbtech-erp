import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.corporate_tax import (
    CorporateTaxError, cm_base, cotisation_minimale, css_rate, instalments, is_rate, liquidate,
)


class TestRates(unittest.TestCase):
    def test_is_rate_is_proportional(self):
        self.assertEqual(is_rate(D("99999999.99")), D("0.20"))
        self.assertEqual(is_rate(D("100000000")), D("0.35"))
        self.assertEqual(is_rate(D("10"), "financial"), D("0.40"))
        with self.assertRaises(CorporateTaxError):
            is_rate(10, "other")

    def test_css(self):
        self.assertEqual(css_rate(D("999999")), D("0"))
        self.assertEqual(css_rate(D("1000000")), D("0.015"))
        self.assertEqual(css_rate(D("8000000")), D("0.025"))
        self.assertEqual(css_rate(D("10000000")), D("0.035"))
        self.assertEqual(css_rate(D("40000000")), D("0.05"))

    def test_cotisation_minimale(self):
        self.assertEqual(cotisation_minimale(D("2000000")), D("5000.00"))
        self.assertEqual(cotisation_minimale(D("400000")), D("3000.00"))  # floor
        self.assertEqual(cotisation_minimale(D("4000000"), reduced=True), D("6000.00"))
        self.assertEqual(cotisation_minimale(D("4000000"), exempt=True), D("0.00"))

    def test_cm_base(self):
        balances = {"7111": D("-1000000"), "71211": D("-500000"), "7161": D("-20000"), "7180": D("-5000"),
                    "7331": D("-1000"), "7191": D("-9999"), "7511": D("-50000"), "6111": D("400000")}
        self.assertEqual(cm_base(balances), D("1526000.00"))


class TestLiquidation(unittest.TestCase):
    def test_profit(self):
        liq = liquidate(D("3000000"), D("200000"), D("50000"), D("20000000"), losses_carried=D("150000"),
                        instalments_paid=D("400000"))
        self.assertEqual(liq.taxable_profit, D("3000000.00"))
        self.assertEqual(liq.is_amount, D("600000.00"))
        self.assertEqual(liq.cm_amount, D("50000.00"))
        self.assertFalse(liq.cm_applies)
        self.assertEqual(liq.css_amount, D("45000.00"))
        self.assertEqual(liq.balance, D("200000.00"))
        self.assertEqual(liq.total_to_pay, D("245000.00"))

    def test_loss_pays_cotisation_minimale(self):
        liq = liquidate(D("-120000"), D("20000"), D("0"), D("2000000"), instalments_paid=D("6000"))
        self.assertEqual(liq.tax_loss, D("100000.00"))
        self.assertEqual(liq.taxable_profit, D("0.00"))
        self.assertTrue(liq.cm_applies)
        self.assertEqual(liq.tax_due, D("5000.00"))
        self.assertEqual(liq.balance, D("-1000.00"))  # credit
        self.assertEqual(liq.total_to_pay, D("0.00"))

    def test_losses_cannot_make_profit_negative(self):
        liq = liquidate(D("100000"), 0, 0, D("0"), losses_carried=D("300000"), cm_exempt=True)
        self.assertEqual(liq.taxable_profit, D("0.00"))
        self.assertEqual(liq.tax_due, D("0.00"))


class TestInstalments(unittest.TestCase):
    def test_calendar_year(self):
        self.assertEqual(instalments(D("100000.02"), date(2027, 1, 1)), [
            (date(2027, 3, 31), D("25000.01")), (date(2027, 6, 30), D("25000.01")),
            (date(2027, 9, 30), D("25000.01")), (date(2027, 12, 31), D("24999.99")),
        ])

    def test_july_year(self):
        dates = [d for d, _ in instalments(1000, date(2026, 7, 1))]
        self.assertEqual(dates, [date(2026, 9, 30), date(2026, 12, 31), date(2027, 3, 31), date(2027, 6, 30)])


if __name__ == "__main__":
    unittest.main()
