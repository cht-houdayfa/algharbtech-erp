import base64
import binascii
import os

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools.mimetypes import guess_mimetype

from .teachers_api import STAFF

# Files a teacher may attach to a lesson or homework: documents and photos (of the board, of an exercise).
TYPES = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp",
    "heic": "image/heic", "heif": "image/heif",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xls": "application/vnd.ms-excel",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "ppt": "application/vnd.ms-powerpoint",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "odt": "application/vnd.oasis.opendocument.text",
}
# Content that a browser could run, whatever the file's name says.
UNSAFE = ("text/html", "image/svg+xml", "application/javascript", "text/javascript", "application/xhtml+xml", "text/xml",
          "application/xml")
MAX_FILES = 5
MAX_BYTES = 10 * 1024 * 1024
MODEL = "algharb.school.diary"


def file_type(name, data):
    """The stored type of a file, from its name, or a UserError when the school does not accept it."""
    ext = os.path.splitext(name or "")[1].lower().lstrip(".")
    if ext not in TYPES:
        return None
    sniffed = guess_mimetype(data[:2048], default="")
    if sniffed in UNSAFE or (TYPES[ext].startswith("image/") and sniffed and not sniffed.startswith("image/")
                             and ext not in ("heic", "heif")):
        return None
    return TYPES[ext]


class AlgharbSchoolDiaryFiles(models.Model):
    """Files of a diary entry (exercise sheets, photos of the board): Odoo attachments of the entry, never public.
    Odoo deletes a record's attachments with it."""
    _inherit = MODEL

    attachment_ids = fields.One2many("ir.attachment", "res_id", string="Files",
                                     domain=[("res_model", "=", MODEL), ("res_field", "=", False)])


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def _algharb_diary_files(self, entry):
        files = self.env["ir.attachment"].sudo().search([("res_model", "=", MODEL), ("res_id", "=", entry.id)], order="id")
        return [{"id": f.id, "name": f.name, "size": f.file_size, "mimetype": f.mimetype} for f in files]

    @api.model
    def _algharb_diary_row(self, entry):
        row = super()._algharb_diary_row(entry)
        row["files"] = self._algharb_diary_files(entry)
        return row

    @api.model
    def _algharb_diary_file(self, file_id):
        """(attachment, diary entry) of a diary file of this company."""
        att = self.env["ir.attachment"].sudo().browse(int(file_id or 0)).exists()
        entry = att and att.res_model == MODEL and self.env[MODEL].sudo().browse(att.res_id).exists()
        if not entry or entry.company_id != self.env.company:
            raise UserError(self.env._("This file no longer exists."))
        return att, entry

    @api.model
    def _algharb_diary_file_added(self, entry):
        """Hook: a file was added to a diary entry (the families' app notifies them)."""

    @api.model
    def algharb_school_diary_attach(self, entry_id, name, data_b64):
        """Adds a file to a diary entry the user may write (its subject's teacher, or office staff)."""
        entry = self.env[MODEL].sudo().browse(int(entry_id or 0)).exists()
        if not entry or entry.company_id != self.env.company:
            raise UserError(self.env._("Save the lesson or homework first, then add its files."))
        self._algharb_teaching(entry.class_id.id, entry.subject_id.id)
        if entry.class_id.year_id.state == "closed":
            raise UserError(self.env._("The school year %s is closed.", entry.class_id.year_id.name))
        Att = self.env["ir.attachment"].sudo()
        if Att.search_count([("res_model", "=", MODEL), ("res_id", "=", entry.id)]) >= MAX_FILES:
            raise UserError(self.env._("At most %s files per lesson.", MAX_FILES))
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
        att = Att.create({"name": name, "raw": data, "mimetype": mimetype, "res_model": MODEL, "res_id": entry.id,
                          "company_id": entry.company_id.id, "public": False})
        self._algharb_diary_file_added(entry)
        return {"file": {"id": att.id, "name": att.name, "size": att.file_size, "mimetype": att.mimetype}}

    @api.model
    def algharb_school_diary_detach(self, file_id):
        """Removes a file: the person who added it, or office staff."""
        att, entry = self._algharb_diary_file(file_id)
        self._algharb_teaching(entry.class_id.id, entry.subject_id.id)
        if entry.class_id.year_id.state == "closed":
            raise UserError(self.env._("The school year %s is closed.", entry.class_id.year_id.name))
        if not self.env.user.has_group(STAFF) and att.create_uid != self.env.user:
            raise UserError(self.env._("Only the person who added this file, or the school's office, can remove it."))
        att.unlink()
        return True

    @api.model
    def algharb_school_diary_download(self, file_id):
        """A diary file for the school's staff and the class's teachers."""
        att, entry = self._algharb_diary_file(file_id)
        self._algharb_teaching(entry.class_id.id)
        return {"name": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw or b"").decode()}
