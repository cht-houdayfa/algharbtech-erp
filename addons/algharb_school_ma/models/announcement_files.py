import base64
import binascii
import os

from odoo import api, fields, models
from odoo.exceptions import UserError

from .diary_files import MAX_BYTES, MAX_FILES, file_type

MODEL = "algharb.school.announcement"


class AlgharbSchoolAnnouncementFiles(models.Model):
    """Files of a notice (a letter, a list of supplies, a trip's programme): Odoo attachments of the notice, never
    public. Odoo deletes a record's attachments with it."""
    _inherit = MODEL

    attachment_ids = fields.One2many("ir.attachment", "res_id", string="Files",
                                     domain=[("res_model", "=", MODEL), ("res_field", "=", False)])


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def _algharb_announcement_files(self, notice):
        files = self.env["ir.attachment"].sudo().search([("res_model", "=", MODEL), ("res_id", "=", notice.id)], order="id")
        return [{"id": f.id, "name": f.name, "size": f.file_size, "mimetype": f.mimetype} for f in files]

    @api.model
    def _algharb_announcement_row(self, notice):
        row = super()._algharb_announcement_row(notice)
        row["files"] = self._algharb_announcement_files(notice)
        return row

    @api.model
    def _algharb_announcement_file(self, file_id):
        """(attachment, notice) of a notice's file of this company."""
        att = self.env["ir.attachment"].sudo().browse(int(file_id or 0)).exists()
        notice = att and att.res_model == MODEL and self.env[MODEL].sudo().browse(att.res_id).exists()
        if not notice or notice.company_id != self.env.company:
            raise UserError(self.env._("This file no longer exists."))
        return att, notice

    @api.model
    def algharb_school_announcement_attach(self, announcement_id, name, data_b64):
        """Adds a file to a notice: its author, or the director."""
        notice = self._algharb_my_announcement(announcement_id)
        Att = self.env["ir.attachment"].sudo()
        if Att.search_count([("res_model", "=", MODEL), ("res_id", "=", notice.id)]) >= MAX_FILES:
            raise UserError(self.env._("At most %s files per announcement.", MAX_FILES))
        name = os.path.basename(str(name or "").replace("\\", "/")).strip()[:120]
        try:
            data = base64.b64decode(data_b64 or "", validate=True)
        except (binascii.Error, ValueError):
            data = b""
        if not name or not data:
            raise UserError(self.env._("The file is empty or could not be read."))
        if len(data) > MAX_BYTES:
            raise UserError(self.env._("The file is larger than 10 MB."))
        mimetype = file_type(name, data)
        if not mimetype:
            raise UserError(self.env._("Send a PDF, a photo or a Word, Excel or PowerPoint file."))
        att = Att.create({"name": name, "raw": data, "mimetype": mimetype, "res_model": MODEL, "res_id": notice.id,
                          "company_id": notice.company_id.id, "public": False})
        return {"file": {"id": att.id, "name": att.name, "size": att.file_size, "mimetype": att.mimetype}}

    @api.model
    def algharb_school_announcement_detach(self, file_id):
        """Removes a file of a notice: its author, or the director."""
        att, notice = self._algharb_announcement_file(file_id)
        self._algharb_my_announcement(notice.id)
        att.unlink()
        return True

    @api.model
    def algharb_school_announcement_download(self, file_id):
        """A notice's file, for the school's staff and for the teachers who can see the notice (theirs, or one to the
        whole school)."""
        att, notice = self._algharb_announcement_file(file_id)
        if self._algharb_staff_or_teacher() and notice.author_id != self.env.user and notice.audience != "school":
            raise UserError(self.env._("This file no longer exists."))
        return {"name": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw or b"").decode()}
