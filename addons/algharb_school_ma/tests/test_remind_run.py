from unittest.mock import patch

from odoo.addons.base.tests.test_ir_cron import CronMixinCase
from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged
from odoo.tools import mute_logger

from ..models.family import ResPartner


@tagged("post_install", "-at_install")
class TestRemindRun(TransactionCase, CronMixinCase):
    """"Remind every family": in the background, family by family."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.company.email = "contact@ecole.example.ma"
        cls.office = new_test_user(cls.env, "remind-office", groups="algharb_school_ma.group_school_manager,account.group_account_manager")
        cls.S = S = cls.env["algharb.student"].with_user(cls.office)
        # Families other tests or the demo left behind do not count here.
        cls.env["algharb.student"].search([]).guardian_id.algharb_school_reminded_on = "2999-01-01"
        S.algharb_school_year_save({"name": "2024-2025", "date_start": "2024-09-01", "date_end": "2025-06-30"})
        year = S.env["algharb.school.year"].search([("name", "=", "2024-2025")], limit=1)
        level = S.algharb_school_level_save({"name": "CM2 rappels", "cycle": "primary", "tuition": 1000})
        klass = S.algharb_school_class_save({"name": "CM2-R", "year_id": year.id, "level_id": level["id"]})
        cls.families = cls.env["res.partner"]
        for i in range(3):
            row = S.algharb_school_student_create({
                "name": f"Eleve {i}", "class_id": klass["id"], "enrolment_date": "2024-09-01",
                "guardian": {"name": f"Famille R{i}", "email": f"r{i}@example.ma", "lang": "fr"}})
            cls.families |= cls.env["res.partner"].browse(row["guardian_id"])
        S.algharb_school_bill("2024-09-01", "2024-09-01")

    def _work(self):
        with self.enter_registry_test_mode():
            self.env.ref("algharb_school_ma.ir_cron_remind_families").method_direct_trigger()

    def _mails(self):
        return self.env["mail.mail"].search([("model", "=", "res.partner"), ("res_id", "in", self.families.ids)])

    def test_runs_in_the_background(self):
        with self.capture_triggers("algharb_school_ma.ir_cron_remind_families") as capture:
            started = self.S.algharb_school_remind_all()
        self.assertEqual(len(capture.records), 1)
        self.assertEqual((started["state"], started["left"], started["sent"]), ("running", started["total"], 0))
        self.assertFalse(self._mails())
        self.S.algharb_school_remind_all()  # pressed twice: the same run
        self.assertEqual(self.env["algharb.school.remind.run"].search_count([("state", "=", "running")]), 1)
        self._work()
        status = self.S.algharb_school_remind_status()
        self.assertEqual((status["state"], status["left"], status["sent"], status["failed"]), ("done", 0, 3, []))
        self.assertEqual(status["by"], self.office.name)
        self.assertEqual(len(self._mails()), 3)
        self.assertTrue(all(self._mails().mapped("attachment_ids")))
        history = self.env["algharb.school.reminder"].search([("guardian_id", "in", self.families.ids)])
        self.assertEqual(history.create_uid, self.office)  # in the name of the person who asked
        # The same day again: everyone was already reminded this week.
        self.S.algharb_school_remind_all()
        self._work()
        status = self.S.algharb_school_remind_status()
        self.assertEqual((status["sent"], status["recent"]), (0, status["total"]))
        self.assertEqual(len(self._mails()), 3)

    def test_goes_on_after_an_interruption(self):
        self.S.algharb_school_remind_all()
        run = self.env["algharb.school.remind.run"].search([], limit=1)
        run.pending_ids = [(6, 0, self.families.ids)]
        run._algharb_remind_next()
        self.assertEqual((len(run.pending_ids), run.sent, len(self._mails())), (2, 1, 1))
        self._work()
        self.assertEqual((run.state, run.sent), ("done", 3))
        self.assertEqual(sorted(self._mails().mapped("res_id")), sorted(self.families.ids))  # nobody twice

    @mute_logger("odoo.addons.algharb_school_ma.models.remind_run")
    def test_one_failure_does_not_stop_the_others(self):
        self.S.algharb_school_remind_all()
        bad, remind = self.families[1], ResPartner._algharb_school_remind

        def broken(partner, force=False):
            result = remind(partner, force=force)
            if partner == bad:
                raise ValueError("no PDF")
            return result

        with patch.object(ResPartner, "_algharb_school_remind", broken):
            self._work()
        status = self.S.algharb_school_remind_status()
        self.assertEqual((status["state"], status["sent"], status["failed"]), ("done", 2, [bad.name]))
        self.assertEqual(sorted(self._mails().mapped("res_id")), sorted((self.families - bad).ids))  # nothing half done
        self.assertFalse(bad.algharb_school_reminded_on)
        self.S.algharb_school_remind_all()  # pressing again reaches the one that failed
        self._work()
        self.assertEqual(self.S.algharb_school_remind_status()["sent"], 1)

    def test_checks(self):
        teacher = new_test_user(self.env, "remind-teacher", groups="algharb_school_ma.group_school_teacher")
        with self.assertRaises(AccessError):
            self.S.with_user(teacher).algharb_school_remind_all()
        self.env.company.email = False
        with self.assertRaises(UserError):
            self.S.algharb_school_remind_all()
