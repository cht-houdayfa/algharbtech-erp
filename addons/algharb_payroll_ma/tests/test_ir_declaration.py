import base64
from datetime import date
from xml.etree import ElementTree as ET

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestIrDeclaration(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.company.write({"ma_dgi_commune_code": "141.01.01", "ma_representative_last_name": "ALAMI",
                           "ma_representative_first_name": "Omar", "street": "45 Bd Mohammed V", "city": "Casablanca",
                           "vat": "40123456"})
        Emp = cls.env["hr.employee"]
        cls.salma = Emp.create({"name": "سلمى بناني", "ma_cnss_name": "BENNANI SALMA", "wage": 10000,
                                "marital": "married", "children": 1, "identification_id": "BK204518",
                                "ssnid": "112233445", "private_street": "12 rue Atlas", "private_city": "Casablanca"})
        cls.karim = Emp.create({"name": "Karim Tazi", "wage": 4000, "identification_id": "AB1"})
        Payslip = cls.env["algharb.payslip"]
        for month in (1, 2, 3):
            Payslip.generate_for_month(2026, month)
        slips = Payslip.search([("date_from", ">=", date(2026, 1, 1))])
        slips.filtered(lambda s: s.employee_id == cls.salma and s.date_from.month == 1).allowances_exempt = 500
        slips.action_validate()
        # A draft payslip of another month is left out.
        Payslip.create({"employee_id": cls.salma.id, "date_from": date(2026, 4, 1), "date_to": date(2026, 4, 30)})

    def _declaration(self):
        return self.env["algharb.ir.declaration"].create({"year": 2026})

    def test_compute_and_generate(self):
        decl = self._declaration()
        decl.action_compute()
        line = decl.line_ids.filtered(lambda l: l.employee_id == self.salma)
        self.assertEqual((line.last_name, line.first_name), ("BENNANI", "SALMA"))
        self.assertEqual(line.payslip_count, 3)
        self.assertEqual(line.days, 78)
        self.assertEqual(line.taxable_gross, 30000)
        self.assertEqual(line.gross, 30500)
        self.assertEqual(line.exempt, 500)
        self.assertEqual(line.reductions, 2)
        slips = self.env["algharb.payslip"].search([("employee_id", "=", self.salma.id), ("state", "=", "done")])
        self.assertAlmostEqual(line.ir, sum(slips.mapped("ir")))
        self.assertEqual(decl.tax_id, "40123456")
        self.assertEqual(line.warning, "")
        self.assertTrue(decl.line_ids.filtered(lambda l: l.employee_id == self.karim).warning)  # no address

        decl.action_generate()
        self.assertEqual(decl.state, "generated")
        self.assertEqual(decl.declaration_filename, "TraitementEtSalaire_40123456_2026.xml")
        root = ET.fromstring(base64.b64decode(decl.declaration_file))
        self.assertEqual(root.findtext("commune/code"), "141.01.01")
        self.assertEqual(root.findtext("effectifTotal"), "2")
        self.assertAlmostEqual(float(root.findtext("totalMtIrPrelevePP")), decl.total_ir, places=2)

    def test_missing_commune_blocks_the_file(self):
        self.company.ma_dgi_commune_code = False
        decl = self._declaration()
        decl.action_compute()
        with self.assertRaises(UserError):
            decl.action_generate()

    def test_no_payslips(self):
        decl = self.env["algharb.ir.declaration"].create({"year": 2020})
        with self.assertRaises(UserError):
            decl.action_compute()

    def test_2027_is_computed_but_its_file_waits_for_the_rate_code(self):
        Payslip = self.env["algharb.payslip"]
        Payslip.browse(Payslip.generate_for_month(2027, 1)).action_validate()
        decl = self.env["algharb.ir.declaration"].create({"year": 2027})
        decl.action_compute()
        self.assertEqual(len(decl.line_ids), 2)
        self.assertFalse(any(decl.line_ids.mapped("rate_code")))
        with self.assertRaisesRegex(UserError, "2027"):
            decl.action_generate()
        self.assertEqual(decl.state, "computed")
        self.assertFalse(decl.declaration_file)
