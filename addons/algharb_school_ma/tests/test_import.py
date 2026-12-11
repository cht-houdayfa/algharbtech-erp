import base64
from datetime import date

from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, new_test_user, tagged


def b64(rows):
    return base64.b64encode("\n".join(";".join(r) for r in rows).encode("utf-8-sig")).decode()


@tagged("post_install", "-at_install")
class TestSchoolImport(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.algharb_school_sibling_discount = 0
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "I-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        cls.level = S.algharb_school_level_save({"name": "CE1-I", "cycle": "primary", "tuition": 1000})
        cls.cls = S.algharb_school_class_save({"name": "CE1-IA", "year_id": cls.year["id"], "level_id": cls.level["id"]})
        cls.old = S.algharb_school_student_create({"name": "Sara Alaoui", "massar_code": "G111111111", "class_id": cls.cls["id"],
                                                   "guardian": {"name": "Famille Alaoui", "phone": "06 61 00 00 01"}})

    def test_students_and_families(self):
        S = self.S
        data = b64([
            ["Nom de l'élève", "Code Massar", "Classe", "Parent / tuteur", "Téléphone du parent", "Langue de la famille", "Transport"],
            ["Sara Alaoui", "G111111111", "ce1-ia", "Famille Alaoui", "", "", "oui"],          # update, same family
            ["Rayan Alaoui", "", "CE1-IA", "M. Alaoui", "0661000001", "fr", ""],              # same family by phone
            ["Adam Tazi", "G222222222", "CE1-IA", "Famille Tazi", "0662000002", "arabe", ""],  # new family
            ["Lina Tazi", "", "CE1-IA", "Famille Tazi", "", "", "non"],                       # sibling in the file
            ["Omar", "", "CM9", "Famille X", "", "", ""],                                     # unknown class
        ])
        preview = S.algharb_school_import_preview("students", "eleves.csv", data)
        self.assertEqual(preview["counts"], {"create": 3, "update": 1, "skip": 0, "error": 1})
        rows = preview["rows"]
        self.assertEqual([n["code"] for r in rows[:4] for n in r["notes"]], ["family", "family", "new_family", "sibling"])
        self.assertEqual(rows[4]["errors"], ["class_unknown"])
        self.assertFalse(self.env["algharb.student"].search([("name", "=", "Adam Tazi")]))  # preview writes nothing
        result = S.algharb_school_import_apply("students", "eleves.csv", data)
        self.assertEqual((result["created"], result["updated"], result["skipped"], result["failed"]), (3, 1, 1, []))
        Student = self.env["algharb.student"]
        sara, rayan = Student.browse(self.old["id"]), Student.search([("name", "=", "Rayan Alaoui")])
        adam, lina = Student.search([("name", "=", "Adam Tazi")]), Student.search([("name", "=", "Lina Tazi")])
        self.assertTrue(sara.transport)
        self.assertEqual(rayan.guardian_id, sara.guardian_id)
        self.assertEqual(lina.guardian_id, adam.guardian_id)
        self.assertEqual((adam.guardian_id.lang, adam.guardian_id.phone, adam.massar_code), ("ar_001", "06 62 00 00 02", "G222222222"))
        # Importing the same file again creates nothing new.
        again = S.algharb_school_import_apply("students", "eleves.csv", data)
        self.assertEqual((again["created"], again["updated"]), (0, 4))

    def test_teachers_subjects_timetable(self):
        S = self.S
        res = S.algharb_school_import_apply("teachers", "t.csv", b64([
            ["Nom de l'enseignant", "E-mail", "Matières enseignées", "Heures par semaine"],
            ["Karim Idrissi", "karim@school.example", "Maths", "24"], ["Nadia Berrada", "", "Français", ""]]))
        self.assertEqual((res["created"], res["failed"]), (2, []))
        res = S.algharb_school_import_apply("subjects", "s.csv", b64([
            ["المستوى", "المادة", "المعامل"], ["CE1-I", "Maths", "3"], ["CE1-I", "Français", "2"], ["CE9", "Maths", "1"]]))
        self.assertEqual((res["created"], res["skipped"]), (2, 1))
        res = S.algharb_school_import_apply("subjects", "s.csv", b64([["Level", "Subject", "Coefficient"], ["ce1-i", "maths", "4"]]))
        self.assertEqual(res["updated"], 1)
        maths = self.env["algharb.school.subject"].search([("name", "=", "Maths"), ("level_id", "=", self.level["id"])])
        self.assertEqual(maths.coefficient, 4)
        rows = [["Class", "Day", "Start", "End", "Subject", "Teacher", "Room"],
                ["CE1-IA", "Monday", "08:30", "10:30", "Maths", "Karim Idrissi", "Salle 7"],
                ["CE1-IA", "lundi", "10:30", "12:00", "Français", "Nadia Berrada", "Salle 7"],
                ["CE1-IA", "الثلاثاء", "08:30", "09:30", "Maths", "", ""],
                ["CE1-IA", "Monday", "09:00", "10:00", "Français", "", ""],      # clashes with Maths
                ["CE1-IA", "Monday", "14:00", "15:00", "Sport", "", ""]]          # unknown subject
        preview = S.algharb_school_import_preview("timetable", "edt.csv", b64(rows))
        self.assertEqual(preview["rows"][0]["notes"], [{"code": "new_room", "name": "Salle 7"}])
        self.assertEqual(preview["rows"][4]["errors"], ["subject_unknown"])
        res = S.algharb_school_import_apply("timetable", "edt.csv", b64(rows))
        self.assertEqual((res["created"], res["skipped"], [f["line"] for f in res["failed"]]), (3, 1, [5]))
        cls = self.env["algharb.school.class"].browse(self.cls["id"])
        self.assertEqual(len(cls.slot_ids), 3)
        hours = {a.subject_id.name: (a.teacher_id.name, a.hours) for a in cls.assignment_ids}
        self.assertEqual(hours, {"Maths": ("Karim Idrissi", 3.0), "Français": ("Nadia Berrada", 1.5)})
        self.assertEqual(self.env["algharb.school.room"].search_count([("name", "=", "Salle 7")]), 1)

    def test_rights(self):
        secretary = new_test_user(self.env, "sec-import", groups="algharb_school_ma.group_school_user")
        S = self.S.with_user(secretary)
        data = b64([["Subject", "Level"], ["Arts", "CE1-I"]])
        self.assertFalse(S.algharb_school_import_preview("subjects", "s.csv", data)["can_import"])
        with self.assertRaises(AccessError):
            S.algharb_school_import_apply("subjects", "s.csv", data)
        res = S.algharb_school_import_apply("students", "e.csv", b64([["Pupil name", "Guardian"], ["Nour", "Famille Nour"]]))
        self.assertEqual(res["created"], 1)

    def test_excel_template(self):
        from openpyxl import load_workbook
        import io
        out = self.S.algharb_school_import_template(
            "students", "fr", {"name": "Nom de l'élève", "class": "Classe", "guardian": "Parent / tuteur",
                               "guardian_phone": "Téléphone du parent"},
            {"class": "Comme dans l'année scolaire"}, {"data": "Élèves", "help": "Aide"})
        self.assertEqual(out["filename"], "students-fr.xlsx")
        book = load_workbook(io.BytesIO(base64.b64decode(out["data"])))
        lists = book["lists"]
        classes = [c.value for c in next(col for col in lists.iter_cols() if col[0].value == "classes")[1:] if c.value]
        self.assertIn("CE1-IA", classes)  # the school's own classes of the year in the drop-down
        # Read back: the template imports nothing but is understood.
        preview = self.S.algharb_school_import_preview("students", out["filename"], out["data"])
        self.assertEqual((preview["rows"], preview.get("missing", [])), ([], []))
