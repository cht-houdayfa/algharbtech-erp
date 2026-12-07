import unittest
from decimal import Decimal as D

from ..lib.statements import build, income_statement, unmapped


def entries(*moves):
    """Each move is a list of (account, debit, credit); returns balances by code."""
    balances = {}
    for move in moves:
        assert sum(d - c for _, d, c in move) == 0, move
        for code, debit, credit in move:
            balances[code] = balances.get(code, D(0)) + D(debit) - D(credit)
    return balances


# A small trading company's first year.
CAPITAL = [("5141", 500000, 0), ("1111", 0, 500000)]
TRUCK = [("2340", 200000, 0), ("5141", 0, 200000)]
PURCHASE = [("6111", 100000, 0), ("34552", 20000, 0), ("44111", 0, 120000)]
SALE = [("34211", 180000, 0), ("7111", 0, 150000), ("44552", 0, 30000)]
SALARY = [("6171", 40000, 0), ("5141", 0, 40000)]
DEPRECIATION = [("6193", 40000, 0), ("28340", 0, 40000)]
INTEREST = [("6311", 5000, 0), ("5141", 0, 5000)]
TAX = [("6701", 3000, 0), ("4453", 0, 3000)]

YEAR = (CAPITAL, TRUCK, PURCHASE, SALE, SALARY, DEPRECIATION, INTEREST, TAX)


def pl_only(balances):
    return {c: b for c, b in balances.items() if c[0] in "67"}


class TestIncomeStatement(unittest.TestCase):
    def test_results(self):
        cpc = income_statement(pl_only(entries(*YEAR)))
        self.assertEqual(cpc["C_I"], D("150000.00"))
        self.assertEqual(cpc["C_611"], D("100000.00"))
        self.assertEqual(cpc["C_II"], D("180000.00"))
        self.assertEqual(cpc["C_III"], D("-30000.00"))
        self.assertEqual(cpc["C_VI"], D("-5000.00"))
        self.assertEqual(cpc["C_VII"], D("-35000.00"))
        self.assertEqual(cpc["C_XI"], D("-35000.00"))
        self.assertEqual(cpc["C_XIII"], D("-38000.00"))


class TestBilan(unittest.TestCase):
    def test_balanced(self):
        balances = entries(*YEAR)
        st = build(balances, pl_only(balances))
        self.assertTrue(st.balanced)
        self.assertEqual(st.assets["A_COR"], (D("200000.00"), D("40000.00"), D("160000.00")))
        self.assertEqual(st.assets["A_CRE"][2], D("200000.00"))
        self.assertEqual(st.assets["A_TRE"][2], D("255000.00"))
        self.assertEqual(st.liabilities["P_CAP"], D("500000.00"))
        self.assertEqual(st.liabilities["P_RNE"], D("-38000.00"))
        self.assertEqual(st.liabilities["P_RAN"], D("0.00"))
        self.assertEqual(st.liabilities["P_DPC"], D("153000.00"))
        self.assertEqual(st.assets["A_TOTAL"][2], D("615000.00"))

    def test_unclosed_previous_year_goes_to_retained_earnings(self):
        current_sale = [("34211", 60000, 0), ("7111", 0, 60000)]
        balances = entries(*YEAR, current_sale)
        st = build(balances, pl_only(entries(current_sale)))
        self.assertTrue(st.balanced)
        self.assertEqual(st.liabilities["P_RNE"], D("60000.00"))
        self.assertEqual(st.liabilities["P_RAN"], D("-38000.00"))

    def test_closed_previous_year(self):
        # The loss of the earlier year was moved to retained earnings at closing.
        balances = entries(CAPITAL, [("1169", 38000, 0), ("5141", 0, 38000)])
        st = build(balances, {})
        self.assertTrue(st.balanced)
        self.assertEqual(st.liabilities["P_RAN"], D("-38000.00"))

    def test_bank_overdraft_is_a_liability(self):
        balances = entries([("6111", 10000, 0), ("5141", 0, 10000)], [("5161", 2000, 0), ("1111", 0, 2000)])
        st = build(balances, pl_only(balances))
        self.assertTrue(st.balanced)
        self.assertEqual(st.assets["A_TRE"][2], D("2000.00"))
        self.assertEqual(st.liabilities["P_TRE"], D("10000.00"))

    def test_outstanding_payments_net_with_the_bank(self):
        # A cheque issued but not cashed sits on 514103 (credit) next to the bank (514101).
        balances = entries([("514101", 5000, 0), ("1111", 0, 5000)], [("6111", 1200, 0), ("514103", 0, 1200)])
        st = build(balances, pl_only(balances))
        self.assertEqual(st.assets["A_TRE"][2], D("3800.00"))
        self.assertEqual(st.liabilities["P_TRE"], D("0.00"))
        self.assertTrue(st.balanced)

    def test_unmapped(self):
        self.assertEqual(unmapped({"999999": D("12"), "5141": D("3"), "8000": D("0")}), {"999999": D("12.00")})


if __name__ == "__main__":
    unittest.main()
