import io
import json
import os
import unittest

from ..lib import ma_import as mi

FRONTEND_DICTS = os.path.join(os.path.dirname(__file__), "..", "..", "..", "frontend", "src", "i18n", "dictionaries")


def csv_bytes(text, encoding="utf-8-sig"):
    return text.encode(encoding)


class TestReading(unittest.TestCase):
    def test_csv_semicolon_utf8_bom(self):
        rows = mi.read_table("c.csv", csv_bytes("Nom;ICE\nAtlas;001234567000089\n\n"))
        self.assertEqual(rows, [["Nom", "ICE"], ["Atlas", "001234567000089"]])

    def test_csv_comma_and_windows_arabic(self):
        rows = mi.read_table("c.csv", csv_bytes("الاسم,المدينة\nشركة الأطلس,فاس\n", "cp1256"))
        self.assertEqual(rows[1], ["شركة الأطلس", "فاس"])

    def test_xlsx(self):
        from openpyxl import Workbook
        book = Workbook()
        book.active.append(["Name", "Quantity", "Price"])
        book.active.append(["Ciment", 12.0, 45.5])
        buf = io.BytesIO()
        book.save(buf)
        self.assertEqual(mi.read_table("p.xlsx", buf.getvalue()), [["Name", "Quantity", "Price"], ["Ciment", "12", "45.5"]])

    def test_errors(self):
        for name, data, code in [("a.pdf", b"x", "file_type"), ("a.xlsx", b"not excel", "file_unreadable")]:
            with self.assertRaisesRegex(ValueError, code):
                mi.read_table(name, data)
        big = "name\n" + "x\n" * (mi.MAX_ROWS + 1)
        with self.assertRaisesRegex(ValueError, "too_many_rows"):
            mi.read_table("a.csv", big.encode())


class TestValues(unittest.TestCase):
    def test_numbers(self):
        self.assertEqual(mi.number("1 234,50"), 1234.5)
        self.assertEqual(mi.number("1,234.50 MAD"), 1234.5)
        self.assertEqual(mi.number("1.234,50 DH"), 1234.5)
        self.assertEqual(mi.number("12"), 12.0)
        self.assertIsNone(mi.number(""))
        with self.assertRaises(ValueError):
            mi.number("abc")

    def test_ice_and_vat(self):
        self.assertEqual(mi.ice("1234567000089"), "001234567000089")
        self.assertEqual(mi.vat_rate("20%"), "20")
        self.assertEqual(mi.vat_rate("0.1"), "10")
        self.assertEqual(mi.vat_rate("Exonéré"), "0")
        self.assertIsNone(mi.vat_rate(" "))
        with self.assertRaises(ValueError):
            mi.vat_rate("14")


class TestContacts(unittest.TestCase):
    def test_parse(self):
        rows = [
            ["Raison sociale", "Client ou fournisseur", "ICE", "E-mail", "Ville", "Colonne libre"],
            ["Atlas SARL", "Client", "1234567000089", "Contact@Atlas.ma", "Fès", "x"],
            ["Sahara Trans", "Fournisseur", "", "", "Agadir", ""],
            ["", "both", "12AB", "bad@", "", ""],
            ["atlas sarl", "client", "", "", "", ""],
            ["Rif Négoce", "partenaire", "", "", "", ""],
        ]
        result = mi.parse_contacts(rows)
        self.assertEqual(result["unknown"], ["Colonne libre"])
        self.assertEqual(result["missing"], [])
        first = result["rows"][0]
        self.assertEqual((first["line"], first["errors"]), (2, []))
        self.assertEqual(first["values"]["ice"], "001234567000089")
        self.assertEqual(first["values"]["email"], "contact@atlas.ma")
        self.assertEqual(result["rows"][1]["values"]["role"], "supplier")
        self.assertEqual(result["rows"][2]["errors"], ["name", "ice", "email"])
        self.assertEqual(result["rows"][3]["errors"], ["duplicate"])
        self.assertEqual(result["rows"][4]["errors"], ["role"])

    def test_identifier_columns(self):
        self.assertEqual(mi.parse_contacts([["Ville"], ["Fès"]])["missing"], ["name"])
        by_ice = mi.parse_contacts([["ICE", "Ville"], ["001234567000089", "Fès"], ["", "Rabat"]])
        self.assertEqual(by_ice["missing"], [])
        self.assertEqual([r["errors"] for r in by_ice["rows"]], [[], ["name"]])
        by_code = mi.parse_products([["Reference", "Quantity"], ["CIM-1", "3"], ["", "4"]])
        self.assertEqual([r["errors"] for r in by_code["rows"]], [[], ["name"]])


class TestProducts(unittest.TestCase):
    def test_parse(self):
        rows = [
            ["المنتج", "المرجع", "النوع", "ثمن البيع", "الضريبة على القيمة المضافة", "الكمية"],
            ["إسمنت", "CIM-1", "سلعة", "45,50", "20", "120"],
            ["تركيب", "", "خدمة", "300", "10%", ""],
            ["تركيب", "", "خدمة", "300", "", "3"],
            ["حديد", "CIM-1", "x", "-1", "14", "abc"],
        ]
        result = mi.parse_products(rows)
        first, service, bad_service, bad = result["rows"]
        self.assertEqual(first["errors"], [])
        self.assertEqual(first["values"]["price"], 45.5)
        self.assertEqual(first["values"]["vat"], "20")
        self.assertEqual(service["values"]["kind"], "service")
        self.assertEqual(bad_service["errors"], ["qty_service", "duplicate"])
        self.assertEqual(bad["errors"], ["kind", "price", "qty", "vat", "duplicate"])


class TestFrontendTemplates(unittest.TestCase):
    """The template the frontend offers for download must be read back without unknown columns."""

    def test_template_headers_are_recognised(self):
        for lang in ("ar", "fr", "en"):
            path = os.path.join(FRONTEND_DICTS, f"{lang}.json")
            if not os.path.exists(path):
                self.skipTest("frontend not present")
            with open(path, encoding="utf-8") as handle:
                columns = json.load(handle)["import"]["columns"]
            for kind in ("contacts", "products"):
                header = list(columns[kind].values())
                mapped, unknown, missing = mi.map_headers(header, kind)
                self.assertEqual((unknown, missing), ([], []), f"{lang} {kind}")
                self.assertEqual(sorted(mapped.values()), sorted(columns[kind]), f"{lang} {kind}")


if __name__ == "__main__":
    unittest.main()
