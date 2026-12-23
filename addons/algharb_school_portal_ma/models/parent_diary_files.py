import base64
import logging

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import format_date

_logger = logging.getLogger(__name__)


class AlgharbSchoolParent(models.AbstractModel):
    """A file of a child's class diary, for the child's family only."""
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_diary_download(self, student_id, file_id):
        child = self._algharb_child(student_id)
        att, entry = self.env["algharb.student"].sudo()._algharb_diary_file(file_id)
        if not child.class_id or entry.class_id != child.class_id:
            raise UserError(self.env._("This file no longer exists."))
        return {"name": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw or b"").decode()}


class AlgharbStudent(models.Model):
    """A file added to homework still to do reaches the families of the class, once per lesson."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_diary_file_added(self, entry):
        super()._algharb_diary_file_added(entry)
        today = fields.Date.context_today(self)
        if not entry.homework or not entry.due_date or entry.due_date < today:
            return
        try:
            with self.env.cr.savepoint():
                pupils = self.sudo().search([("class_id", "=", entry.class_id.id), ("state", "=", "enrolled")])
                subject, day = entry.subject_id.name, entry.due_date
                for guardian, kids in pupils.grouped("guardian_id").items():
                    if not guardian._algharb_family_users():
                        continue
                    names = ", ".join(kids.mapped("name"))
                    self.env["algharb.push"]._send(guardian._algharb_family_users(), lambda env, subject=subject, day=day, names=names: (
                        env._("Homework with a file: %s", subject),
                        env._("%(names)s: %(subject)s homework due %(date)s, with a file to open.",
                              names=names, subject=subject, date=format_date(env, day)),
                    ), "/parent/homework", tag=f"diary-{entry.id}", key=f"diaryfile:{entry.id}:{guardian.id}")
        except Exception:  # noqa: BLE001 - a notification must never stop the upload
            _logger.exception("Diary file notification failed for entry %s", entry.id)
