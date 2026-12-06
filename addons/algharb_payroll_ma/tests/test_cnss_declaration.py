import base64

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged

from .test_ma_cnss_ebds import a02, preetabli


@tagged("post_install", "-at_install")
class TestCnssDeclaration(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        Emp = cls.env["hr.employee"]
        cls.amine = Emp.create({"name": "Amine", "wage": 8000, "ssnid": "150077249"})
        cls.sara = Emp.create({"name": "سارة", "wage": 3000, "ssnid": "", "identification_id": "AB12345"})
        Slip = cls.env["algharb.payslip"]
        cls.slips = Slip.browse(Slip.generate_for_month(2026, 11))
        cls.slips.filtered(lambda s: s.employee_id == cls.amine).cnss_days = 22
        cls.file = preetabli(a02("150077249", "AMINE"), a02("186640785", "ALAOUI AMINE"))

    def _declaration(self):
        return self.env["algharb.cnss.declaration"].create({
            "preetabli_file": base64.b64encode(self.file), "preetabli_filename": "AFFEBDS_2468107_202611.txt",
        })

    def test_requires_validated_payslips(self):
        with self.assertRaises(UserError):
            self._declaration().action_load()

    def test_load_and_generate(self):
        self.slips.action_validate()
        decl = self._declaration()
        decl.action_load()
        self.assertEqual(decl.affiliate, "2468107")
        existing = decl.line_ids.filtered(lambda l: l.kind == "existing")
        entrants = decl.line_ids.filtered(lambda l: l.kind == "entrant")
        self.assertEqual(existing.mapped("cnss_number"), ["150077249", "186640785"])
        self.assertEqual(existing[0].employee_id, self.amine)
        self.assertEqual((existing[0].days, existing[0].capped), (22, 6000))
        self.assertTrue(existing[1].warning)  # listed by the CNSS but no payslip
        self.assertEqual(entrants.employee_id, self.sara)

        # Arabic-only name: the CNSS needs Latin letters.
        with self.assertRaises(UserError):
            decl.action_generate()
        self.sara.ma_cnss_name = "Sara Idrissi"
        decl.action_draft()
        decl.action_load()
        decl.action_generate()

        self.assertEqual(decl.declaration_filename, "DS_2468107_112026.txt")
        lines = base64.b64decode(decl.declaration_file).decode("latin-1").split("\r\n")[:-1]
        self.assertEqual([l[:3] for l in lines], ["B00", "B01", "B02", "B02", "B03", "B04", "B05", "B06"])
        self.assertEqual(lines[2][105:137], "000000" + "22" + "0000000800000" + "000600000" + "  ")
        self.assertEqual(lines[5][16:93], " " * 9 + "SARA IDRISSI".ljust(60) + "AB12345 ")

    def test_bad_file(self):
        decl = self.env["algharb.cnss.declaration"].create({"preetabli_file": base64.b64encode(b"hello")})
        with self.assertRaises(UserError):
            decl.action_load()
