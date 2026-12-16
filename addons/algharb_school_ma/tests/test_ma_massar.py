import datetime
import io
import unittest

try:
    from openpyxl import Workbook, load_workbook
except ImportError:  # pragma: no cover - openpyxl is an Odoo requirement
    Workbook = None

from ..lib.massar_fill import MassarFileError, fill, scan


def massar_like():
    """A class file shaped like Massar's: a title block, a two-row header, one row per pupil."""
    wb = Workbook()
    info = wb.active
    info.title = "Infos"
    info["A1"] = "Royaume du Maroc"
    ws = wb.create_sheet("CE2-1")
    ws["D3"] = "القسم : CE2-1"
    ws["D4"] = "المادة : الرياضيات"
    ws.append([])
    for col, text in zip("ABCDEFG", ["رت", "رقم التلميذ", "اسم التلميذ", "تاريخ الازدياد", "الفرض 1", "الفرض 2", "الأنشطة المندمجة"]):
        ws[f"{col}7"] = text
    ws["E8"] = "النقطة"
    pupils = [("G134567890", "أمين", datetime.date(2017, 3, 1)), ("H123456789", "بسمة", datetime.date(2017, 5, 9)),
              ("J111222333", "شادي", datetime.date(2016, 12, 2))]
    for i, (code, name, born) in enumerate(pupils, start=9):
        ws[f"A{i}"], ws[f"B{i}"], ws[f"C{i}"], ws[f"D{i}"] = i - 8, code, name, born
    ws.protection.sheet = True
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


@unittest.skipIf(Workbook is None, "openpyxl is not installed")
class TestMassarFill(unittest.TestCase):
    def test_scan_finds_pupils_and_mark_columns(self):
        sheets = scan(massar_like())
        self.assertEqual([s["name"] for s in sheets], ["CE2-1"])
        self.assertEqual(sheets[0]["pupils"], 3)
        headers = {c["index"]: c["header"] for c in sheets[0]["columns"]}
        self.assertEqual(headers[5], "الفرض 1 / النقطة")
        self.assertIn(6, headers)
        self.assertNotIn(1, headers)  # row numbers
        self.assertNotIn(3, headers)  # names
        self.assertNotIn(4, headers)  # dates of birth

    def test_fill_writes_only_the_column_and_reports(self):
        data, report = fill(massar_like(), "CE2-1", 5, {"g134567890": 15.5, "H123456789": None, "K000000001": 12}, scale=10)
        ws = load_workbook(io.BytesIO(data))["CE2-1"]
        self.assertEqual(ws["E9"].value, 7.75)
        self.assertIsNone(ws["E10"].value)
        self.assertEqual(ws["C9"].value, "أمين")
        self.assertTrue(ws.protection.sheet)
        self.assertEqual(report, {"written": 1, "no_mark": ["H123456789"], "unknown": ["J111222333"], "missing": ["K000000001"]})

    def test_refuses_other_files(self):
        with self.assertRaises(MassarFileError) as e:
            scan(b"not an excel file")
        self.assertEqual(e.exception.code, "not_xlsx")
        wb = Workbook()
        wb.active["A1"] = "nothing here"
        out = io.BytesIO()
        wb.save(out)
        with self.assertRaises(MassarFileError) as e:
            scan(out.getvalue())
        self.assertEqual(e.exception.code, "no_codes")
        with self.assertRaises(MassarFileError) as e:
            fill(massar_like(), "CE2-1", 3, {})
        self.assertEqual(e.exception.code, "column")


if __name__ == "__main__":
    unittest.main()
