import io
import unittest

from ..lib import school_import as si


def csv_bytes(rows, sep=";"):
    return "\n".join(sep.join(r) for r in rows).encode("utf-8-sig")


class TestSchoolImport(unittest.TestCase):
    def test_headers_in_three_languages(self):
        for header in (["Pupil name", "Class", "Guardian", "Guardian's phone"],
                       ["Nom de l'élève", "Classe", "Parent / tuteur", "Téléphone du parent"],
                       ["اسم التلميذ", "القسم", "ولي الأمر", "هاتف ولي الأمر"]):
            columns, unknown, missing = si.map_headers(header, "students")
            self.assertEqual(sorted(columns.values()), ["class", "guardian", "guardian_phone", "name"], header)
            self.assertEqual((unknown, missing), ([], []))
        columns, unknown, missing = si.map_headers(["Nom", "Couleur préférée"], "students")
        self.assertEqual(unknown, ["Couleur préférée"])
        self.assertEqual(missing, ["guardian"])

    def test_students(self):
        data = csv_bytes([
            ["Nom de l'élève", "Code Massar", "Date de naissance", "Sexe", "Classe", "Parent / tuteur",
             "Téléphone du parent", "E-mail du parent", "Langue de la famille", "Transport", "Cantine", "Bourse %"],
            ["Sara Alaoui", "g134567890", "05/03/2018", "Fille", "CE1-A", "Famille Alaoui", "+212 661-23-45-67",
             "Alaoui@Example.ma", "arabe", "oui", "non", "50"],
            ["", "X1", "2018-13-40", "?", "", "", "12", "nope", "klingon", "peut-être", "", "150"],
        ])
        parsed = si.parse("students", "eleves.csv", data)
        ok, bad = parsed["rows"]
        self.assertEqual(ok["errors"], [])
        v = ok["values"]
        self.assertEqual((v["massar"], v["birth_date"], v["gender"], v["guardian_phone"], v["guardian_email"]),
                         ("G134567890", "2018-03-05", "female", "06 61 23 45 67", "alaoui@example.ma"))
        self.assertEqual((v["guardian_lang"], v["transport"], v["canteen"], v["scholarship"]), ("ar", True, False, 50.0))
        self.assertEqual(sorted(bad["errors"]), sorted(
            ["name", "guardian", "massar", "date", "gender", "lang", "phone", "email", "yesno", "percent"]))
        self.assertEqual(bad["line"], 3)
        self.assertNotIn("raw", bad)

    def test_timetable_days_and_times(self):
        data = csv_bytes([["القسم", "اليوم", "البداية", "النهاية", "المادة", "الأستاذ", "القاعة"],
                          ["CE1-A", "الإثنين", "08:30", "9h30", "Maths", "Karim", "Salle 1"],
                          ["CE1-A", "Samedi", "10:00", "09:00", "Maths", "", ""],
                          ["CE1-A", "Sunday", "10:00", "11:00", "", "", ""]])
        rows = si.parse("timetable", "edt.csv", data)["rows"]
        self.assertEqual((rows[0]["values"]["day"], rows[0]["values"]["start_h"], rows[0]["values"]["end_h"]), ("0", 8.5, 9.5))
        self.assertEqual(rows[0]["errors"], [])
        self.assertEqual(rows[1]["values"]["day"], "5")
        self.assertEqual(rows[1]["errors"], ["time"])
        self.assertEqual(sorted(rows[2]["errors"]), ["day", "subject"])
        self.assertEqual(si.weekday("1"), "0")

    def test_teachers_and_subjects(self):
        rows = si.parse("teachers", "t.csv", csv_bytes([["Teacher name", "Email", "Hours per week"],
                                                        ["Karim Idrissi", "K@ecole.ma", "24"], ["X", "bad", "80"]]))["rows"]
        self.assertEqual((rows[0]["values"]["email"], rows[0]["values"]["weekly_hours"], rows[0]["errors"]), ("k@ecole.ma", 24.0, []))
        self.assertEqual(sorted(rows[1]["errors"]), ["email", "hours"])
        rows = si.parse("subjects", "s.csv", csv_bytes([["Niveau", "Matière", "Coefficient"], ["CE1", "Arabe", "3"],
                                                        ["", "Maths", "0"]]))["rows"]
        self.assertEqual((rows[0]["values"]["coefficient"], rows[0]["errors"]), (3.0, []))
        self.assertEqual(sorted(rows[1]["errors"]), ["coefficient", "level"])

    def test_competencies(self):
        data = csv_bytes([
            ["المستوى", "المادة", "الأسدس", "الرمز", "الكفاية (بالعربية)", "الكفاية (بالفرنسية)"],
            ["CE1", "العربية", "الأسدس الأول", "L1", "يقرأ نصاً قصيراً", "Lire un texte court"],
            ["CE1", "", "3", "", "", ""],
        ])
        rows = si.parse("competencies", "grille.csv", data)["rows"]
        self.assertEqual(rows[0]["errors"], [])
        self.assertEqual((rows[0]["values"]["term"], rows[0]["values"]["names"]),
                         ("1", {"ar": "يقرأ نصاً قصيراً", "fr": "Lire un texte court"}))
        self.assertEqual(sorted(rows[1]["errors"]), ["code", "competency", "subject", "term"])

    def test_excel_and_errors(self):
        from openpyxl import Workbook
        book = Workbook()
        sheet = book.active
        sheet.append(["Subject", "Level", "Coefficient"])
        sheet.append(["Français", "CP", 2])
        buf = io.BytesIO()
        book.save(buf)
        rows = si.parse("subjects", "s.xlsx", buf.getvalue())["rows"]
        self.assertEqual(rows[0]["values"]["coefficient"], 2.0)
        for name, data, code in (("a.pdf", b"x", "file_type"), ("a.csv", b"", "empty"), ("a.xlsx", b"nope", "file_unreadable")):
            with self.assertRaisesRegex(ValueError, code):
                si.parse("subjects", name, data)
        with self.assertRaisesRegex(ValueError, "kind"):
            si.parse("rooms", "a.csv", b"x")


class TestTemplatesMatchReader(unittest.TestCase):
    """The frontend's downloadable templates must be read back: every label maps to its column."""

    def test_frontend_labels(self):
        import json
        import pathlib
        folder = pathlib.Path(__file__).resolve().parents[3] / "frontend" / "src" / "i18n" / "dictionaries"
        if not folder.is_dir():
            self.skipTest("frontend not checked out next to the addons")
        for lang in ("ar", "fr", "en"):
            columns = json.loads((folder / f"{lang}.json").read_text(encoding="utf-8"))["import"]["columns"]
            for kind in si.KINDS:
                labels = columns[kind]
                mapped, unknown, missing = si.map_headers(list(labels.values()), kind)
                self.assertEqual((unknown, missing), ([], []), (lang, kind))
                self.assertEqual(sorted(mapped.values()), sorted(labels), (lang, kind))


class TestExcelTemplates(unittest.TestCase):
    """The Excel templates are read back by the importer, and every word their drop-downs offer is understood."""

    def setUp(self):
        try:
            import openpyxl  # noqa: F401
            import xlsxwriter  # noqa: F401
        except ImportError:
            self.skipTest("xlsxwriter and openpyxl are Odoo requirements")

    def test_choices_are_understood(self):
        from ..lib import school_template as st
        for lang, choices in st.CHOICES.items():
            self.assertEqual(sorted(si.GENDERS[si.norm(w)] for w in choices["gender"]), ["female", "male"], lang)
            self.assertEqual(sorted(si.LANGS[si.norm(w)] for w in choices["lang"]), ["ar", "en", "fr"], lang)
            self.assertEqual([si.yes_no(w) for w in choices["yesno"]], [True, False], lang)
            self.assertEqual([si.weekday(w) for w in choices["day"]], ["0", "1", "2", "3", "4", "5"], lang)
            self.assertEqual([si.term(w) for w in choices["term"]], ["1", "2"], lang)

    def test_template_read_back(self):
        from openpyxl import load_workbook

        from ..lib import school_template as st
        columns = {"class": "Classe", "day": "Jour", "start": "Début", "end": "Fin", "subject": "Matière",
                   "teacher": "Enseignant", "room": "Salle"}
        data = st.build("timetable", "fr", columns, {"day": "Lundi à samedi"}, {"data": "Emploi du temps", "help": "Aide"},
                        {"classes": ["CE1-A", "CE2-A"], "subjects": ["Arabe"], "teachers": [], "rooms": None})
        rows = si.read_table("emploi.xlsx", data)
        self.assertEqual(rows, [list(columns.values())])  # only the header: nothing to import by mistake
        mapped, unknown, missing = si.map_headers(rows[0], "timetable")
        self.assertEqual((sorted(mapped.values()), unknown, missing), (sorted(columns), [], []))
        book = load_workbook(io.BytesIO(data))
        self.assertEqual(book.sheetnames, ["Emploi du temps", "Aide", "lists"])
        sheet = book["Emploi du temps"]
        sources = {next(iter(v.sqref.ranges)).min_col: v.formula1 for v in sheet.data_validations.dataValidation}
        self.assertEqual((sources[1], sources[2]), ("lists!$F$2:$F$3", "lists!$D$2:$D$7"))  # classes, days
        self.assertNotIn(6, sources)  # no teacher yet: no drop-down
        self.assertEqual(sheet.column_dimensions["C"].number_format, "@")  # times kept as typed
        with self.assertRaises(ValueError):
            st.build("parents", "fr", columns)
        # Arabic templates read right to left.
        ar = load_workbook(io.BytesIO(st.build("students", "ar", {"name": "اسم التلميذ", "guardian": "ولي الأمر"})))
        self.assertTrue(ar.worksheets[0].sheet_view.rightToLeft)
