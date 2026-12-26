import unittest

from ..lib.levels import level_rank, propose_next_levels


def propose(*names, decided=()):
    return propose_next_levels([{"key": n, "names": [n], "cycle": None, "decided": n in decided} for n in names])


class TestLevels(unittest.TestCase):
    def test_rank_from_name(self):
        for rank, names in enumerate((
            ("PS", "Petite section", "القسم الصغرى"), ("MS", "Moyenne Section"), ("GS", "Grande section"),
            ("CP", "1AP", "1 AEP", "1ère année primaire", "الأول ابتدائي", "السنة الأولى ابتدائي"),
            ("CE1", "ce 1", "2AP", "الثاني ابتدائي", "المستوى الثاني ابتدائي"), ("CE2", "CE2-A", "3AP"),
            ("CM1", "4AP", "الرابعة ابتدائي"), ("CM2", "5AP", "5ème AEP"), ("6AP", "6 AEP", "السادس ابتدائي"),
            ("1AC", "1ASC", "1ère année collège", "الأولى إعدادي"), ("2AC", "الثانية إعدادي"), ("3AC", "3ème année collège"),
            ("TC", "TCS", "TC Sciences", "Tronc commun lettres", "الجذع المشترك العلمي"),
            ("1Bac", "1BAC SM", "1ère Bac", "الأولى باكالوريا"), ("2Bac", "2 BAC PC", "2ème année Baccalauréat", "الثانية بكالوريا"),
        )):
            for name in names:
                with self.subTest(name=name):
                    self.assertEqual(level_rank(name), rank)

    def test_unknown_names(self):
        for name in ("", None, "Club", "CPGE", "PSYCHO", "7AP", "4AC", "Soutien 2", "GSM"):
            with self.subTest(name=name):
                self.assertIsNone(level_rank(name))
        self.assertEqual(level_rank("2ème année", "middle"), 10)
        self.assertIsNone(level_rank("2ème année", "high"))

    def test_chain(self):
        self.assertEqual(propose("GS", "CP", "CE1"), {"GS": ("next", "CP"), "CP": ("next", "CE1"), "CE1": ("last", None)})
        # The order typed does not matter, a level missing in between is reported and not skipped.
        self.assertEqual(propose("CM2", "CE2", "6AP"),
                         {"CE2": ("missing", "CM1 / 4AP"), "CM2": ("next", "6AP"), "6AP": ("last", None)})
        self.assertEqual(propose("6AP", "1AC"), {"6AP": ("next", "1AC"), "1AC": ("last", None)})

    def test_streams_unknown_and_decided(self):
        result = propose("TC", "1BAC SM", "1BAC SE", "Club", "CP", "CE1", decided=("CP",))
        self.assertEqual(result["TC"], ("choose", None))
        self.assertEqual(result["1BAC SM"], ("last", None))
        self.assertEqual(result["Club"], ("unknown", None))
        self.assertNotIn("CP", result)


if __name__ == "__main__":
    unittest.main()
