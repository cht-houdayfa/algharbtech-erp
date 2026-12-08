import base64
import unittest

from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, new_test_user, tagged


def b64(text):
    return base64.b64encode(text.encode("utf-8-sig")).decode()


EMPLOYEES = b64(
    "Nom et prénom;CIN;N° CNSS;Date d'embauche;Type de contrat;Salaire de base;Situation familiale;Enfants à charge;"
    "Service;Poste;RIB\n"
    "Fatima Zahra Alaoui;AB123456;123456789;01/03/2021;CDI;8 500,00;Mariée;2;Comptabilité;Comptable;"
    "007780000123456789012345\n"
    "Youssef Amrani;K98765;;2024-09-01;ANAPEC;3500;Célibataire;;Ventes;Commercial;\n"
    "Omar Bennis;123;;;;;;;;;\n"
)


@tagged("post_install", "-at_install")
class TestImportEmployees(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        if "hr.employee" not in cls.env:
            raise unittest.SkipTest("Employees need the hr module")
        cls.company = cls.env.company
        cls.manager = new_test_user(cls.env, login="hr_importer", groups="base.group_user,hr.group_hr_manager")
        cls.Import = cls.env["algharb.import"].with_user(cls.manager)
        cls.existing = cls.env["hr.employee"].create({"name": "Youssef A.", "identification_id": "K98765"})

    def test_preview_and_apply(self):
        preview = self.Import.algharb_import_preview("employees", "staff.csv", EMPLOYEES)
        self.assertEqual([r["action"] for r in preview["rows"]], ["create", "update", "error"])
        self.assertEqual(preview["rows"][2]["errors"], ["cin"])
        self.assertTrue(preview["can_import"])
        result = self.Import.algharb_import_apply("employees", "staff.csv", EMPLOYEES)
        self.assertEqual(result, {"created": 1, "updated": 1, "skipped": 1, "failed": []})
        fatima = self.env["hr.employee"].search([("identification_id", "=", "AB123456")])
        self.assertEqual((fatima.ssnid, str(fatima.contract_date_start), fatima.wage, fatima.marital, fatima.children),
                         ("123456789", "2021-03-01", 8500, "married", 2))
        self.assertEqual(fatima.contract_type_id, self.env.ref("hr.contract_type_permanent"))
        self.assertEqual((fatima.department_id.name, fatima.job_title), ("Comptabilité", "Comptable"))
        self.assertEqual(fatima.bank_account_ids.acc_number, "007780000123456789012345")
        self.assertEqual(fatima.bank_account_ids.partner_id, fatima.work_contact_id)
        self.assertEqual((self.existing.name, self.existing.wage, self.existing.contract_type_id),
                         ("Youssef Amrani", 3500, self.env.ref("hr.contract_type_intern")))
        # the same file again only updates; the department is not created twice
        again = self.Import.algharb_import_apply("employees", "staff.csv", EMPLOYEES)
        self.assertEqual((again["created"], again["updated"]), (0, 2))
        self.assertEqual(self.env["hr.department"].search_count([("name", "=", "Comptabilité")]), 1)
        self.assertEqual(len(fatima.bank_account_ids), 1)

    def test_rights(self):
        officer = new_test_user(self.env, login="hr_officer", groups="base.group_user,hr.group_hr_user")
        Import = self.env["algharb.import"].with_user(officer)
        self.assertFalse(Import.algharb_import_preview("employees", "staff.csv", EMPLOYEES)["can_import"])
        with self.assertRaises(AccessError):
            Import.algharb_import_apply("employees", "staff.csv", EMPLOYEES)
