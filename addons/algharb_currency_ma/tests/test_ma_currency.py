import unittest
from datetime import date, datetime
from decimal import Decimal as D

from ..lib.bam import RateError, change_pct, check_rate, expected_day, mad_per_unit, odoo_rate, parse_rates, rate_date

SAMPLE = [
    {"date": "2026-12-09T12:30:00", "libDevise": "EUR", "moyen": 10.7542, "uniteDevise": 1},
    {"date": "2026-12-09T12:30:00", "libDevise": "USD", "moyen": 9.2531, "uniteDevise": 1},
    {"date": "2026-12-09T12:30:00", "libDevise": "JPY", "moyen": 6.0215, "uniteDevise": 100},
    {"date": "2026-12-09T12:30:00", "libDevise": "XXX", "moyen": None, "uniteDevise": 1},
    {"date": "2026-12-09T12:30:00", "libDevise": "GBP", "moyen": "12,4810", "uniteDevise": "1"},
]


class TestParse(unittest.TestCase):
    def test_rates(self):
        rates = parse_rates(SAMPLE)
        self.assertEqual(rates["EUR"], D("10.7542"))
        self.assertEqual(rates["JPY"], D("0.060215"))  # quoted per 100 yen
        self.assertEqual(rates["GBP"], D("12.4810"))
        self.assertNotIn("XXX", rates)
        self.assertEqual(set(parse_rates(SAMPLE, wanted={"USD"})), {"USD"})
        self.assertEqual(parse_rates({"libDevise": "eur", "moyen": 10.5, "uniteDevise": 1}), {"EUR": D("10.5")})
        self.assertEqual(parse_rates("oops"), {})
        self.assertEqual(rate_date(SAMPLE, date(2000, 1, 1)), date(2026, 12, 9))
        self.assertEqual(rate_date([], date(2000, 1, 1)), date(2000, 1, 1))

    def test_check(self):
        self.assertEqual(check_rate("10,75"), D("10.75"))
        for bad in ("abc", "0", "-3", "1e9", "nan"):
            with self.assertRaises(RateError):
                check_rate(bad)


class TestConversion(unittest.TestCase):
    def test_round_trip(self):
        self.assertAlmostEqual(odoo_rate("10.7542"), 1 / 10.7542, places=10)
        self.assertEqual(mad_per_unit(odoo_rate("10.7542")), D("10.754200"))
        self.assertEqual(change_pct("10", "10.25"), 2.5)
        self.assertIsNone(change_pct(None, "10"))

    def test_expected_day(self):
        self.assertEqual(expected_day(datetime(2026, 12, 9, 14, 0)), date(2026, 12, 9))  # Wednesday afternoon
        self.assertEqual(expected_day(datetime(2026, 12, 9, 9, 0)), date(2026, 12, 8))   # before publication
        self.assertEqual(expected_day(datetime(2026, 12, 13, 15, 0)), date(2026, 12, 11))  # Sunday -> Friday
        self.assertEqual(expected_day(datetime(2026, 12, 14, 9, 0)), date(2026, 12, 11))   # Monday morning


if __name__ == "__main__":
    unittest.main()
