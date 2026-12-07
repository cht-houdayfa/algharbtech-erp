import unittest
from datetime import date
from decimal import Decimal as D

from ..lib.ma_bank_csv import BankCsvError, import_keys, parse, parse_amount, parse_date


class TestAmounts(unittest.TestCase):
    def test_formats(self):
        cases = {
            "1 234,56": D("1234.56"), "1.234,56": D("1234.56"), "1,234.56": D("1234.56"), "1 234,5": D("1234.5"),
            "-250": D("-250"), "(250,00)": D("-250.00"), "250,00 DH": D("250.00"), "1.250": D("1250"),
            "1,250,000": D("1250000"), "12.5": D("12.5"), "": None, "  ": None, "MAD": None,
        }
        for text, expected in cases.items():
            self.assertEqual(parse_amount(text), expected, text)

    def test_dates(self):
        self.assertEqual(parse_date("05/11/2026"), date(2026, 11, 5))
        self.assertEqual(parse_date("2026-11-05"), date(2026, 11, 5))
        self.assertEqual(parse_date("05-11-26"), date(2026, 11, 5))
        self.assertEqual(parse_date("05/11/2026 10:32"), date(2026, 11, 5))
        self.assertIsNone(parse_date("Solde initial"))


class TestStatements(unittest.TestCase):
    def test_debit_credit_columns_with_preamble(self):
        content = (
            "Relevé de compte;;;;\n"
            "Compte;007 780 0001234567890123 45;;;\n"
            "Date opération;Date valeur;Libellé;Débit;Crédit\n"
            "Solde initial;;;;10 000,00\n"
            "03/11/2026;03/11/2026;VIR RECU SOUK PRO SARL FAC/2026/0412;;48 600,00\n"
            "04/11/2026;05/11/2026;FRAIS TENUE DE COMPTE;45,00;\n"
            "04/11/2026;05/11/2026;TVA S/COMMISSION;4,50;\n"
            "Total;;;49,50;48 600,00\n"
        ).encode("cp1252")
        rows = parse(content)
        self.assertEqual([(r.date, r.amount) for r in rows], [
            (date(2026, 11, 3), D("48600.00")), (date(2026, 11, 4), D("-45.00")), (date(2026, 11, 4), D("-4.50")),
        ])
        self.assertEqual(rows[0].label, "VIR RECU SOUK PRO SARL FAC/2026/0412")

    def test_signed_amount_comma_separated(self):
        rows = parse("Date,Description,Amount,Reference\n2026-11-03,Card payment,-1200.50,TX1\n2026-11-04,Transfer in,300,TX2\n")
        self.assertEqual([(r.amount, r.ref) for r in rows], [(D("-1200.50"), "TX1"), (D("300"), "TX2")])

    def test_arabic_headers(self):
        rows = parse("التاريخ;البيان;مدين;دائن\n10/11/2026;تحويل وارد;;1500,00\n".encode())
        self.assertEqual(rows[0].amount, D("1500.00"))
        self.assertEqual(rows[0].label, "تحويل وارد")

    def test_errors(self):
        with self.assertRaises(BankCsvError) as e:
            parse("a;b\n1;2\n")
        self.assertEqual(e.exception.code, "header")
        with self.assertRaises(BankCsvError) as e:
            parse("Date;Libellé;Montant\nSolde;;100\n")
        self.assertEqual(e.exception.code, "empty")

    def test_import_keys_tell_identical_rows_apart(self):
        rows = parse("Date;Libellé;Montant\n04/11/2026;FRAIS;-45\n04/11/2026;FRAIS;-45\n")
        keys = import_keys(7, rows)
        self.assertEqual(len(set(keys)), 2)
        self.assertEqual(keys, import_keys(7, rows))
        self.assertNotEqual(keys, import_keys(8, rows))


if __name__ == "__main__":
    unittest.main()
