import io
import unittest
import zipfile
from datetime import date
from decimal import Decimal as D
from xml.etree import ElementTree as ET

from ..lib.simpl_tva import (
    Deduction, SimplTvaError, filing_deadline, period_bounds, previous_period, releve_xml, vat_balance, zip_file,
)


def row(**kw):
    values = dict(
        number="F-2026-118", description="Achat marchandises", untaxed=D("1000"), tax=D("200"),
        rate=D("20"), supplier_if="1234567", supplier_name="SOUSS FOURNITURES", supplier_ice="001525874000045",
        payment_mode="transfer", payment_date=date(2026, 11, 20), invoice_date=date(2026, 11, 3),
    )
    values.update(kw)
    return Deduction(**values)


class TestPeriods(unittest.TestCase):
    def test_bounds(self):
        self.assertEqual(period_bounds(2026, 11, False), (date(2026, 11, 1), date(2026, 11, 30)))
        self.assertEqual(period_bounds(2026, 12, False), (date(2026, 12, 1), date(2026, 12, 31)))
        self.assertEqual(period_bounds(2026, 4, True), (date(2026, 10, 1), date(2026, 12, 31)))
        with self.assertRaises(SimplTvaError):
            period_bounds(2026, 5, True)


class TestBalance(unittest.TestCase):
    def test_due(self):
        self.assertEqual(vat_balance(5000, 3000), (D("2000.00"), D("0.00")))

    def test_credit_with_prorata(self):
        # 3 000 x 80 % = 2 400 deductible; 2 000 - 2 400 - 1 000 -> credit 1 400.
        self.assertEqual(vat_balance(2000, 3000, prorata=80, previous_credit=1000), (D("0.00"), D("1400.00")))


class TestReleve(unittest.TestCase):
    def test_structure(self):
        xml = releve_xml("40123456", 2026, 11, "cash", [row(), row(number="F-9", payment_mode="check", prorata=80)])
        root = ET.fromstring(xml)
        self.assertEqual(root.tag, "DeclarationReleveDeduction")
        self.assertEqual([c.tag for c in root], ["identifiantFiscal", "annee", "periode", "regime", "releveDeductions"])
        self.assertEqual(root.findtext("regime"), "1")
        rds = root.findall("releveDeductions/rd")
        self.assertEqual(
            [c.tag for c in rds[0]],
            ["ord", "num", "des", "mht", "tva", "ttc", "refF", "tx", "prorata", "mp", "dpai", "dfac"],
        )
        self.assertEqual([c.tag for c in rds[0].find("refF")], ["if", "nom", "ice"])
        self.assertEqual(
            [rds[0].findtext(t) for t in ("ord", "mht", "tva", "ttc", "tx", "prorata", "mp/id", "dpai", "dfac")],
            ["1", "1000.00", "200.00", "1200.00", "20.00", "100", "4", "2026-11-20", "2026-11-03"],
        )
        self.assertEqual((rds[1].findtext("ord"), rds[1].findtext("mp/id"), rds[1].findtext("prorata")), ("2", "2", "80"))
        self.assertTrue(xml.startswith(b"<?xml version='1.0' encoding='UTF-8'?>"))

    def test_requires_fiscal_id(self):
        with self.assertRaises(SimplTvaError):
            releve_xml("", 2026, 11, "cash", [])

    def test_zip(self):
        data = zip_file("releve.xml", b"<x/>")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            self.assertEqual(z.read("releve.xml"), b"<x/>")


class TestDeadlines(unittest.TestCase):
    def test_filing_deadline(self):
        from datetime import date
        self.assertEqual(filing_deadline(date(2026, 11, 30)), date(2026, 12, 31))
        self.assertEqual(filing_deadline(date(2026, 12, 31)), date(2027, 1, 31))
        self.assertEqual(filing_deadline(date(2027, 1, 31)), date(2027, 2, 28))
        self.assertEqual(filing_deadline(date(2026, 3, 31)), date(2026, 4, 30))

    def test_previous_period(self):
        from datetime import date
        self.assertEqual(previous_period(date(2026, 12, 8), False), (2026, 11))
        self.assertEqual(previous_period(date(2027, 1, 3), False), (2026, 12))
        self.assertEqual(previous_period(date(2026, 12, 8), True), (2026, 3))
        self.assertEqual(previous_period(date(2026, 2, 8), True), (2025, 4))
