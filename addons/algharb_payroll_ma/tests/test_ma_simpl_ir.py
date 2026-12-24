import unittest
from datetime import date
from decimal import Decimal as D
from xml.etree import ElementTree as ET

from ..lib.simpl_ir import Declarant, Declaration, Employee, SimplIrError, filename, rate_code, xml

PERSON_ORDER = [
    "nom", "prenom", "adressePersonnelle", "numCNI", "numCE", "numPPR", "numCNSS", "ifu", "salaireBaseAnnuel",
    "mtBrutTraitementSalaire", "periode", "mtExonere", "mtEcheances", "nbrReductions", "mtIndemnite", "mtAvantages",
    "mtRevenuBrutImposable", "mtFraisProfess", "mtCotisationAssur", "mtAutresRetenues", "mtRevenuNetImposable",
    "mtTotalDeduction", "irPreleve", "casSportif", "numMatricule", "datePermis", "dateAutorisation",
    "refSituationFamiliale", "refTaux",
]


def employee(**kw):
    values = dict(
        last_name="BENNANI", first_name="SALMA", address="12 rue Atlas, Casablanca", cin="BK204518",
        cnss_number="112233445", number="5", marital="married", reductions=3, days=312,
        base_salary=D("102000"), gross=D("122000"), exempt=D("6000"), taxable_gross=D("116000"),
        frais_pro=D("35000"), social=D("5937.60"), net_taxable=D("75062.40"), ir=D("14500"),
    )
    values.update(kw)
    return Employee(**values)


def declaration(people=None, year=2026, **kw):
    declarant = Declarant(tax_id="40123456", company_name="Atlas Distribution SARL", commune_code="141.01.01",
                          address="45 Bd Mohammed V, Casablanca", representative_last_name="ALAMI",
                          representative_first_name="Omar", representative_cin="BE998877", cnss_number="2468107", **kw)
    return Declaration(declarant, year, date(year, 1, 1), date(year, 12, 31),
                       people if people is not None else [employee(), employee(last_name="TAZI", first_name="KARIM",
                       marital="single", reductions=0, number="7", gross=D("60000"), exempt=D("0"),
                       base_salary=D("60000"), taxable_gross=D("60000"), frais_pro=D("21000"), social=D("4581.60"),
                       net_taxable=D("34418.40"), ir=D("2100"))])


class TestSimplIr(unittest.TestCase):
    def test_header_and_totals(self):
        root = ET.fromstring(xml(declaration()))
        self.assertEqual(root.tag, "TraitementEtSalaire")
        header = [child.tag for child in root]
        self.assertEqual(header[:9], ["identifiantFiscal", "nom", "prenom", "raisonSociale", "exerciceFiscalDu",
                                      "exerciceFiscalAu", "annee", "commune", "adresse"])
        self.assertEqual(header[-1], "listPersonnelPermanent")
        self.assertEqual(root.findtext("commune/code"), "141.01.01")
        self.assertEqual(root.findtext("effectifTotal"), "2")
        self.assertEqual(root.findtext("totalMtRevenuBrutImposablePP"), "176000.00")
        self.assertEqual(root.findtext("totalMtIrPrelevePP"), "16600.00")
        self.assertEqual(root.findtext("totalMtTotalDeductionPP"), "66519.20")
        self.assertEqual(root.findtext("totalSommePayeRTS"), "182000.00")
        self.assertEqual(root.findtext("montantPermanent"), "182000.00")

    def test_person(self):
        root = ET.fromstring(xml(declaration()))
        first = root.find("listPersonnelPermanent/PersonnelPermanent")
        self.assertEqual([c.tag for c in first], PERSON_ORDER)
        self.assertEqual(first.findtext("mtTotalDeduction"), "40937.60")
        self.assertEqual(first.findtext("refSituationFamiliale/code"), "M")
        self.assertEqual(first.findtext("refTaux/code"), "TPP.25.2009")
        second = root.findall("listPersonnelPermanent/PersonnelPermanent")[1]
        self.assertEqual(second.findtext("refTaux/code"), "TPP.35.2009")
        self.assertEqual(second.findtext("refSituationFamiliale/code"), "C")

    def test_rate_code(self):
        self.assertEqual(rate_code(D("78000"), 2026), "TPP.35.2009")
        self.assertEqual(rate_code(D("78000.01"), 2026), "TPP.25.2009")

    def test_no_file_before_the_2027_rate_code_is_published(self):
        self.assertEqual(rate_code(D("78000"), 2027), "")
        with self.assertRaises(SimplIrError):
            xml(declaration(year=2027))

    def test_escaping_and_empty(self):
        data = xml(declaration([employee(address="Rés. <A> & B")]))
        self.assertIn(b"R\xc3\xa9s. &lt;A&gt; &amp; B", data)
        root = ET.fromstring(xml(declaration([])))
        self.assertIsNone(root.find("listPersonnelPermanent"))

    def test_checks(self):
        with self.assertRaises(SimplIrError):
            xml(declaration([employee(cin="", cnss_number="")]))
        bad = declaration()
        bad.declarant.commune_code = ""
        with self.assertRaises(SimplIrError):
            xml(bad)

    def test_filename(self):
        self.assertEqual(filename("40123456", 2026), "TraitementEtSalaire_40123456_2026.xml")


if __name__ == "__main__":
    unittest.main()
