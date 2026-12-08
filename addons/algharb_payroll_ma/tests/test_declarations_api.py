import base64

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged

from .test_ma_cnss_ebds import a02, preetabli


@tagged("post_install", "-at_install")
class TestDeclarationsApi(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        Emp = cls.env["hr.employee"]
        cls.amine = Emp.create({"name": "Amine", "wage": 8000, "ssnid": "150077249", "identification_id": "BK1"})
        cls.sara = Emp.create({"name": "سارة", "wage": 3000, "ssnid": ""})
        Slip = cls.env["algharb.payslip"]
        cls.slips = Slip.browse(Slip.generate_for_month(2026, 11))
        cls.slips.action_validate()
        cls.file = base64.b64encode(preetabli(a02("150077249", "AMINE"))).decode()

    def test_cnss_upload_fix_generate(self):
        Decl = self.env["algharb.cnss.declaration"]
        first = Decl.algharb_cnss_upload("AFFEBDS_2468107_202611.txt", self.file)
        decl_id = Decl.algharb_cnss_upload("AFFEBDS_2468107_202611.txt", self.file)
        self.assertFalse(Decl.browse(first).exists())  # same month uploaded again replaces it
        decl = Decl.browse(decl_id)
        row = next(r for r in Decl.algharb_cnss_list() if r["id"] == decl_id)
        self.assertEqual((row["affiliate"], row["month"], row["deadline"]), ("2468107", "2026-11-01", "2026-12-10"))

        detail = decl.algharb_cnss_detail()
        entrant = next(l for l in detail["lines"] if l["kind"] == "entrant")
        existing = next(l for l in detail["lines"] if l["kind"] == "existing")
        self.assertEqual(entrant["employee_id"], self.sara.id)
        self.assertTrue(entrant["warning"])  # Arabic-only name
        with self.assertRaises(UserError):
            decl.algharb_cnss_set_line(existing["id"], cnss_name="X")
        with self.assertRaises(UserError):
            decl.algharb_cnss_set_line(entrant["id"], cnss_name="سارة")
        decl.algharb_cnss_set_line(entrant["id"], cnss_name="Sara Idrissi", cin="ab12345")
        self.assertEqual((self.sara.ma_cnss_name, self.sara.identification_id), ("SARA IDRISSI", "AB12345"))

        self.assertEqual(decl.algharb_cnss_generate(), "DS_2468107_112026.txt")
        self.assertTrue(decl.algharb_cnss_detail()["has_file"])
        # A later correction drops the generated file.
        decl.algharb_cnss_set_line(entrant["id"], cin="AB54321")
        self.assertEqual((decl.state, decl.declaration_file), ("loaded", False))
        decl.algharb_cnss_reload()
        self.assertEqual(decl.line_ids.filtered(lambda l: l.kind == "entrant").cin, "AB54321")

    def test_cnss_empty_upload(self):
        with self.assertRaises(UserError):
            self.env["algharb.cnss.declaration"].algharb_cnss_upload("x.txt", "")

    def test_ir_prepare_and_generate(self):
        Decl = self.env["algharb.ir.declaration"]
        company = self.env.company
        self.sara.identification_id = "AB9"
        company.write({"ma_dgi_commune_code": False, "ma_representative_cin": False})
        with self.assertRaises(UserError):
            Decl.algharb_ir_prepare(3000)
        decl = Decl.browse(Decl.algharb_ir_prepare(2026))
        self.assertEqual(Decl.algharb_ir_prepare(2026), decl.id)  # prepared again, not duplicated
        listing = Decl.algharb_ir_list()
        self.assertIn("ma_dgi_commune_code", listing["missing"])
        self.assertEqual(listing["declarations"][0]["deadline"], "2027-02-28")
        detail = decl.algharb_ir_detail()
        self.assertEqual(len(detail["lines"]), 2)
        self.assertEqual(next(l for l in detail["lines"] if l["cin"] == "BK1")["payslips"], 1)
        with self.assertRaises(UserError):
            decl.algharb_ir_generate()

        company.write({"ma_dgi_commune_code": "141.01.01", "ma_representative_last_name": "ALAMI",
                       "ma_representative_first_name": "Omar", "ma_representative_cin": "BE1234",
                       "street": "45 Bd Mohammed V", "city": "Casablanca", "vat": "40123456"})
        self.assertEqual(Decl.algharb_ir_list()["missing"], [])
        self.assertEqual(decl.algharb_ir_generate(), "TraitementEtSalaire_40123456_2026.xml")
