import unittest

from ..lib import school_import as si
from ..lib import school_template as st
from ..lib.guardians import RELATIONS, normalize_cin


class TestGuardians(unittest.TestCase):
    def test_identity_number(self):
        self.assertEqual(normalize_cin(" be 123-456 "), "BE123456")
        self.assertEqual(normalize_cin(""), "")
        self.assertEqual(normalize_cin(None), "")
        for wrong in ("ABCDEF", "12", "BE12/3456", "بطاقة 123"):
            self.assertIsNone(normalize_cin(wrong), wrong)

    def test_import_columns(self):
        for header, relations in ((["Élève", "Parent / tuteur", "Lien de parenté", "CIN du parent", "2e parent", "Lien du 2e parent", "Téléphone du 2e parent"], ("Père", "Mère")),
                                  (["اسم التلميذ", "ولي الأمر", "صفة ولي الأمر", "رقم بطاقة ولي الأمر", "ولي الأمر الثاني", "صفة الولي الثاني", "هاتف الولي الثاني"], ("الأب", "الأم"))):
            row = si.parse_students([header, ["Sara", "Ali", relations[0], "be123456", "Mona", relations[1], "0661000001"]])["rows"][0]
            v = row["values"]
            self.assertEqual(row["errors"], [])
            self.assertEqual((v["guardian_relation"], v["guardian_cin"], v["guardian2"], v["guardian2_relation"], v["guardian2_phone"]),
                             ("father", "BE123456", "Mona", "mother", "06 61 00 00 01"))

    def test_wrong_values(self):
        row = si.parse_students([["name", "guardian", "relation", "cin"], ["Sara", "Ali", "neighbour", "??"]])["rows"][0]
        self.assertEqual(sorted(row["errors"]), ["cin", "relation"])

    def test_template_choices_are_understood(self):
        keys = [k for k, _l in RELATIONS]
        for lang, choices in st.CHOICES.items():
            self.assertEqual([si.GUARDIAN_RELATIONS.get(si.norm(c)) for c in choices["relation"]], keys, lang)
