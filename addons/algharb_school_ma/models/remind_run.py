import logging
from collections import Counter

from odoo import api, fields, models
from odoo.exceptions import UserError

from .school_api import _ds

_logger = logging.getLogger(__name__)

NAMES_SHOWN = 5


class AlgharbSchoolRemindRun(models.Model):
    """One press of "remind every family": the families still to do and what became of the others.
    Each family's statement is a PDF, so a scheduled job works through them instead of the request that asked."""
    _name = "algharb.school.remind.run"
    _description = "Fee Reminders to Every Family"
    _order = "id desc"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    user_id = fields.Many2one("res.users", string="Asked By", required=True, default=lambda self: self.env.user)
    state = fields.Selection([("running", "Sending"), ("done", "Done")], required=True, default="running", index=True)
    pending_ids = fields.Many2many("res.partner", "algharb_school_remind_run_pending_rel", string="Families Left")
    no_email_ids = fields.Many2many("res.partner", "algharb_school_remind_run_no_email_rel", string="Families Without Email")
    failed_ids = fields.Many2many("res.partner", "algharb_school_remind_run_failed_rel", string="Families Not Reminded")
    total = fields.Integer(string="Families")
    sent = fields.Integer(string="Reminders Sent")
    recent = fields.Integer(string="Already Reminded This Week")
    finished_on = fields.Datetime(string="Finished On")

    def _algharb_row(self):
        self.ensure_one()
        return {
            "state": self.state, "total": self.total, "left": len(self.pending_ids), "sent": self.sent,
            "recent": self.recent, "skipped": self.total - len(self.pending_ids) - self.sent - len(self.failed_ids),
            "no_email": self.no_email_ids[:NAMES_SHOWN].mapped("name"), "failed": self.failed_ids[:NAMES_SHOWN].mapped("name"),
            "by": self.user_id.name, "started_on": fields.Datetime.to_string(self.create_date),
        }

    def _algharb_remind_next(self):
        """Reminds one family, as the person who asked (their name on the family's history), and takes it off the list.
        A family that fails is noted and does not stop the others."""
        self.ensure_one()
        partner = self.pending_ids[:1]
        asker = partner.with_user(self.user_id).with_company(self.company_id).with_context(
            allowed_company_ids=self.company_id.ids, lang=self.user_id.lang, tz=self.user_id.tz)
        vals = {"pending_ids": [(3, partner.id)]}
        try:
            with self.env.cr.savepoint():
                result = asker._algharb_school_remind()
        except Exception:
            _logger.exception("Fee reminder to family %s failed", partner.id)
            vals["failed_ids"] = [(4, partner.id)]
        else:
            reasons = Counter(reason for _p, reason in result["skipped"])
            vals["sent"] = self.sent + len(result["sent"])
            vals["recent"] = self.recent + reasons["recent"]
            if reasons["no_email"]:
                vals["no_email_ids"] = [(4, partner.id)]
        self.write(vals)

    @api.model
    def _cron_algharb_remind(self):
        """Works through the runs, saving after each family: a restart goes on where it stopped, without sending twice.
        Hands over after the time Odoo gives a job (seconds), so that notifications and emails are not held up."""
        Cron = self.env["ir.cron"]
        runs = self.search([("state", "=", "running")], order="id")
        left = sum(len(run.pending_ids) for run in runs)
        if left:
            Cron._commit_progress(remaining=left)
        for run in runs:
            while run.pending_ids:
                run._algharb_remind_next()
                left -= 1
                if not run.pending_ids:
                    run.write({"state": "done", "finished_on": fields.Datetime.now()})
                if not Cron._commit_progress(1, remaining=left):
                    if left:  # other jobs first, then this one again without waiting for the next minute
                        self.env.ref("algharb_school_ma.ir_cron_remind_families")._trigger()
                    return
            if run.state == "running":  # its last families were deleted meanwhile
                run.write({"state": "done", "finished_on": fields.Datetime.now()})


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def algharb_school_remind_all(self):
        """Emails the overdue reminder to every family with overdue fees, in the background. Pressed again while it
        is still sending, it returns the run under way."""
        self._algharb_check()
        company = self.env.company
        if not company.email:
            raise UserError(self.env._("Set your school's email address in Settings first."))
        Run = self.env["algharb.school.remind.run"].sudo()
        run = Run.search([("company_id", "=", company.id), ("state", "=", "running")], limit=1)
        if not run:
            families = self.search([("company_id", "=", company.id)]).guardian_id
            _balances, overdue = self._algharb_balances(families)
            families = families.filtered(lambda p: overdue.get(p.id, 0) > 0)
            if not families:
                raise UserError(self.env._("No family has overdue fees."))
            run = Run.create({"company_id": company.id, "user_id": self.env.uid, "total": len(families),
                              "pending_ids": [(6, 0, families.ids)]})
        self.env.ref("algharb_school_ma.ir_cron_remind_families").sudo()._trigger()
        return run._algharb_row()

    @api.model
    def algharb_school_remind_status(self):
        """The latest run while it is sending, and until the end of the day it was asked; else False."""
        self._algharb_check()
        run = self.env["algharb.school.remind.run"].sudo().search([("company_id", "=", self.env.company.id)], limit=1)
        if not run or (run.state == "done" and
                       _ds(fields.Datetime.context_timestamp(self, run.create_date).date()) != _ds(fields.Date.context_today(self))):
            return False
        return run._algharb_row()
