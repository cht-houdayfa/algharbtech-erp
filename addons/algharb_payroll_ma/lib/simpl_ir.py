"""Annual salaries declaration (état 9421, "traitements et salaires") as the
XML file uploaded to the DGI's SIMPL-IR portal, without Odoo.

The layout (root TraitementEtSalaire, schema traitementSalaire.xsd) was rebuilt
from public implementations, one of which states it matches a file SIMPL-IR
accepted for 2025. Only permanent staff are declared; the occasional staff and
trainee totals are zero and their lists, like the payments list, are left out
(every list is optional). Confirm with one real upload before relying on it.
"""
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from xml.sax.saxutils import escape

CENT = Decimal("0.01")
MARITAL_CODES = {"single": "C", "married": "M", "divorced": "D", "widower": "V", "cohabitant": "C"}
# Professional expenses rate (CGI art. 59): 35 % up to 78 000 MAD of annual taxable gross, 25 % above.
RATE_CODES = {"35": "TPP.35.2009", "25": "TPP.25.2009"}
FRAIS_PRO_THRESHOLD = Decimal("78000")
# From 2027 the rate is 45 % for everyone. The DGI has not published its code yet: no file until it does.
FIRST_YEAR_WITHOUT_CODE = 2027


class SimplIrError(ValueError):
    pass


def _amount(value) -> str:
    return str(Decimal(str(value or 0)).quantize(CENT, rounding=ROUND_HALF_UP))


def rate_code(annual_taxable_gross, year: int) -> str:
    """Code of the professional expenses rate, empty when it is not known for the year."""
    if year >= FIRST_YEAR_WITHOUT_CODE:
        return ""
    return RATE_CODES["25" if Decimal(str(annual_taxable_gross or 0)) > FRAIS_PRO_THRESHOLD else "35"]


@dataclass
class Employee:
    last_name: str
    first_name: str
    address: str
    cin: str
    cnss_number: str
    number: str  # numéro de matricule
    marital: str  # single, married, divorced, widower, cohabitant
    reductions: int  # people giving right to the family deduction
    days: int  # days declared over the year
    base_salary: Decimal
    gross: Decimal  # all pay, exempt elements included
    exempt: Decimal
    taxable_gross: Decimal
    frais_pro: Decimal
    social: Decimal  # CNSS, AMO and complementary health insurance employee shares
    net_taxable: Decimal
    ir: Decimal
    retirement: Decimal = Decimal("0")  # retirement contributions (CIMR) of the employee

    @property
    def total_deductions(self) -> Decimal:
        return Decimal(str(self.frais_pro)) + Decimal(str(self.social)) + Decimal(str(self.retirement))


@dataclass
class Declarant:
    tax_id: str  # identifiant fiscal (IF)
    company_name: str
    commune_code: str  # DGI commune code, e.g. 141.01.01
    address: str
    representative_last_name: str = ""
    representative_first_name: str = ""
    representative_cin: str = ""
    cnss_number: str = ""
    rc_number: str = ""
    tp_number: str = ""
    phone: str = ""
    fax: str = ""
    email: str = ""


@dataclass
class Declaration:
    declarant: Declarant
    year: int
    date_from: date
    date_to: date
    employees: list = field(default_factory=list)


def check(decl: Declaration):
    if decl.year >= FIRST_YEAR_WITHOUT_CODE:
        raise SimplIrError(f"no professional expenses rate code published for {decl.year}")
    d = decl.declarant
    missing = [label for label, value in (("tax ID (IF)", d.tax_id), ("commune code", d.commune_code),
                                          ("address", d.address)) if not value]
    if missing:
        raise SimplIrError("Missing on the declarant: " + ", ".join(missing))
    for e in decl.employees:
        if not (e.cin or e.cnss_number):
            raise SimplIrError(f"{e.last_name} {e.first_name}: CIN or CNSS number required")
        if e.marital not in MARITAL_CODES:
            raise SimplIrError(f"{e.last_name} {e.first_name}: unknown marital status {e.marital!r}")


class _Writer:
    def __init__(self):
        self.lines = ['<?xml version="1.0" encoding="UTF-8"?>']
        self.depth = 0

    def open(self, tag, attrs=""):
        self.lines.append("\t" * self.depth + f"<{tag}{attrs}>")
        self.depth += 1

    def close(self, tag):
        self.depth -= 1
        self.lines.append("\t" * self.depth + f"</{tag}>")

    def leaf(self, tag, value):
        self.lines.append("\t" * self.depth + f"<{tag}>{escape(str(value if value is not None else ''))}</{tag}>")

    def code(self, tag, value):
        self.open(tag)
        self.leaf("code", value)
        self.close(tag)


def xml(decl: Declaration) -> bytes:
    check(decl)
    d, people = decl.declarant, decl.employees
    total = lambda attr: sum((Decimal(str(getattr(e, attr))) for e in people), Decimal("0"))  # noqa: E731
    w = _Writer()
    w.open("TraitementEtSalaire",
           ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="traitementSalaire.xsd"')
    w.leaf("identifiantFiscal", d.tax_id)
    w.leaf("nom", d.representative_last_name)
    w.leaf("prenom", d.representative_first_name)
    w.leaf("raisonSociale", d.company_name)
    w.leaf("exerciceFiscalDu", decl.date_from.isoformat())
    w.leaf("exerciceFiscalAu", decl.date_to.isoformat())
    w.leaf("annee", decl.year)
    w.code("commune", d.commune_code)
    w.leaf("adresse", d.address)
    w.leaf("numeroCIN", d.representative_cin)
    w.leaf("numeroCNSS", d.cnss_number)
    w.leaf("numeroCE", "")
    w.leaf("numeroRC", d.rc_number)
    w.leaf("identifiantTP", d.tp_number)
    w.leaf("numeroFax", d.fax)
    w.leaf("numeroTelephone", d.phone)
    w.leaf("email", d.email)
    w.leaf("effectifTotal", len(people))
    w.leaf("nbrPersoPermanent", len(people))
    w.leaf("nbrPersoOccasionnel", 0)
    w.leaf("nbrStagiaires", 0)
    w.leaf("totalMtRevenuBrutImposablePP", _amount(total("taxable_gross")))
    w.leaf("totalMtRevenuNetImposablePP", _amount(total("net_taxable")))
    w.leaf("totalMtTotalDeductionPP", _amount(sum((e.total_deductions for e in people), Decimal("0"))))
    w.leaf("totalMtIrPrelevePP", _amount(total("ir")))
    for tag in ("totalMtBrutSommesPO", "totalIrPrelevePO", "totalMtBrutTraitSalaireSTG", "totalMtBrutIndemnitesSTG",
                "totalMtRetenuesSTG", "totalMtRevenuNetImpSTG"):
        w.leaf(tag, _amount(0))
    w.leaf("totalSommePayeRTS", _amount(total("gross")))
    w.leaf("totalmtAnuuelRevenuSalarial", _amount(0))
    w.leaf("totalmtAbondement", _amount(0))
    w.leaf("montantPermanent", _amount(total("gross")))
    w.leaf("montantOccasionnel", _amount(0))
    w.leaf("montantStagiaire", _amount(0))
    if people:
        w.open("listPersonnelPermanent")
        for e in people:
            w.open("PersonnelPermanent")
            w.leaf("nom", e.last_name)
            w.leaf("prenom", e.first_name)
            w.leaf("adressePersonnelle", e.address)
            w.leaf("numCNI", e.cin)
            w.leaf("numCE", "")
            w.leaf("numPPR", "")
            w.leaf("numCNSS", e.cnss_number)
            w.leaf("ifu", "")
            w.leaf("salaireBaseAnnuel", _amount(e.base_salary))
            w.leaf("mtBrutTraitementSalaire", _amount(e.gross))
            w.leaf("periode", e.days)
            w.leaf("mtExonere", _amount(e.exempt))
            w.leaf("mtEcheances", _amount(0))
            w.leaf("nbrReductions", e.reductions)
            w.leaf("mtIndemnite", _amount(0))
            w.leaf("mtAvantages", _amount(0))
            w.leaf("mtRevenuBrutImposable", _amount(e.taxable_gross))
            w.leaf("mtFraisProfess", _amount(e.frais_pro))
            w.leaf("mtCotisationAssur", _amount(e.retirement))  # retirement insurance only
            w.leaf("mtAutresRetenues", _amount(e.social))
            w.leaf("mtRevenuNetImposable", _amount(e.net_taxable))
            w.leaf("mtTotalDeduction", _amount(e.total_deductions))
            w.leaf("irPreleve", _amount(e.ir))
            w.leaf("casSportif", "false")
            w.leaf("numMatricule", e.number)
            w.leaf("datePermis", " ")
            w.leaf("dateAutorisation", " ")
            w.code("refSituationFamiliale", MARITAL_CODES[e.marital])
            w.code("refTaux", rate_code(e.taxable_gross, decl.year))
            w.close("PersonnelPermanent")
        w.close("listPersonnelPermanent")
    w.close("TraitementEtSalaire")
    return ("\n".join(w.lines) + "\n").encode("utf-8")


def filename(tax_id: str, year: int) -> str:
    return f"TraitementEtSalaire_{tax_id}_{year}.xml"
