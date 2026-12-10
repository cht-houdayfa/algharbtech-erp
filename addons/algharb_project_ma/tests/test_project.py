from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestProject(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("project.group_project_manager").id),
                                  (4, cls.env.ref("hr_timesheet.group_hr_timesheet_approver").id),
                                  (4, cls.env.ref("account.group_account_invoice").id)]
        cls.Project = cls.env["project.project"]
        cls.customer = cls.env["res.partner"].create({"name": "Riad Fès SARL", "is_company": True})
        cls.me = cls.env["hr.employee"].create({"name": "Karim Consultant", "user_id": cls.env.uid,
                                                "company_id": cls.env.company.id, "hourly_cost": 150})
        cls.other = cls.env["hr.employee"].create({"name": "Nadia Designer", "company_id": cls.env.company.id, "hourly_cost": 100})

    def test_project_tasks_time_invoice(self):
        self.assertEqual([c["id"] for c in self.Project.algharb_project_customers("Riad Fès")], [self.customer.id])
        with self.assertRaises(UserError):
            self.Project.algharb_project_create({"name": "Site web", "rate": 400})
        project = self.Project.browse(self.Project.algharb_project_create({
            "name": "Site web Riad Fès", "partner_id": self.customer.id, "allocated_hours": 40, "rate": 400,
            "date_start": "2026-12-01", "date": "2027-01-31"}))
        detail = project.algharb_project_detail()
        self.assertEqual([s["fold"] for s in detail["stages"]], [False, False, True])
        design = project.algharb_task_create({"name": "Maquettes", "user_ids": [self.env.uid], "allocated_hours": 10})
        dev = project.algharb_task_create({"name": "Intégration", "deadline": "2027-01-15"})
        self.assertEqual(design["stage_id"], detail["stages"][0]["id"])
        Task = self.env["project.task"]
        Task.browse(design["id"]).algharb_task_log(6, "2026-12-02", "Accueil et pages")
        Task.browse(design["id"]).algharb_task_log(2, "2026-12-03", employee_id=self.other.id)
        Task.browse(dev["id"]).algharb_task_log(5, "2026-12-08")
        with self.assertRaises(UserError):
            Task.browse(dev["id"]).algharb_task_log(30)
        moved = Task.browse(design["id"]).algharb_task_move(detail["stages"][2]["id"])
        self.assertTrue(moved["done"])
        row = project._algharb_row()
        self.assertEqual((row["hours"], row["cost"], row["open_tasks"]), (13, 6 * 150 + 2 * 100 + 5 * 150, 1))
        self.assertEqual((row["unbilled_hours"], row["unbilled_amount"]), (13, 5200))
        # Time up to 5 December: the mock-ups only.
        invoice = self.env["account.move"].browse(project.algharb_invoice_time("2026-12-05", vat_rate=0))
        self.assertEqual((invoice.state, invoice.partner_id, invoice.amount_untaxed), ("draft", self.customer, 3200))
        row = project._algharb_row()
        self.assertEqual((row["unbilled_hours"], row["invoiced"]), (5, 3200))
        # A cancelled invoice gives its time back.
        invoice.button_cancel()
        self.assertEqual(project._algharb_row()["unbilled_hours"], 13)
        project.algharb_invoice_time(vat_rate=0)
        self.assertEqual(project._algharb_row()["unbilled_hours"], 0)
        with self.assertRaises(UserError):
            project.algharb_invoice_time(vat_rate=0)
        self.assertIn(project.id, [r["id"] for r in self.Project.algharb_projects("Riad")["rows"]])
        project.algharb_project_archive(False)
        self.assertIn(project.id, [r["id"] for r in self.Project.algharb_projects(status="archived")["rows"]])

    def test_detail_without_hr_rights(self):
        user = self.env["res.users"].create({
            "name": "Chef de projet", "login": "chef.projet@test.ma", "company_id": self.env.company.id,
            "company_ids": [(6, 0, self.env.company.ids)],
            "group_ids": [(6, 0, [self.env.ref("project.group_project_manager").id,
                                  self.env.ref("hr_timesheet.group_hr_timesheet_approver").id])],
        })
        Project = self.Project.with_user(user)
        project = Project.browse(Project.algharb_project_create({"name": "Audit stock"}))
        task = project.algharb_task_create({"name": "Comptage"})
        self.env["project.task"].with_user(user).browse(task["id"]).algharb_task_log(2, employee_id=self.other.id)
        detail = project.algharb_project_detail()
        self.assertTrue(all(e["hourly_cost"] is None for e in detail["employees"]))
        self.assertEqual((detail["hours"], detail["cost"]), (2, 200))
        self.assertNotIn(True, [r["name"] == "Internal" for r in Project.algharb_projects()["rows"]])
