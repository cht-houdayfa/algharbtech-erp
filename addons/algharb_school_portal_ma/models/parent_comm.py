import base64
from datetime import timedelta

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_school_ma.lib.school import format_time
from odoo.addons.algharb_school_ma.models.diary_api import week_of


def _ds(value):
    return value.isoformat() if value else None


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: the class diary and homework of each child, the school's announcements and the
    conversation with the office (all read through sudo, limited to the user's own family)."""
    _inherit = "algharb.school.parent"

    @api.model
    def _algharb_notice_records(self, children, company, limit=50):
        """The school's notices for a family: to the whole school (of its children's year), to one of its children's
        classes, or to the level of one of them in its own year."""
        classes = children.filtered(lambda c: c.state == "enrolled").class_id
        domain = [("company_id", "=", company.id), "|", "|",
                  "&", ("audience", "=", "school"), "|", ("year_id", "in", classes.year_id.ids), ("year_id", "=", False),
                  "&", ("audience", "=", "class"), ("class_ids", "in", classes.ids),
                  "&", ("audience", "=", "level"), ("level_ids", "in", classes.level_id.ids)]
        notices = self.env["algharb.school.announcement"].sudo().search(domain, limit=limit * 2)
        return notices._algharb_for_classes(classes)[:limit]

    @api.model
    def _algharb_notices(self, children, company, limit=50):
        Student = self.env["algharb.student"].sudo()
        return [Student._algharb_announcement_row(n) for n in self._algharb_notice_records(children, company, limit)]

    @api.model
    def algharb_parent_announcement_download(self, file_id):
        """A file of a notice that reaches the family."""
        guardian, children, company = self._algharb_parent()
        att, notice = self.env["algharb.student"].sudo().with_company(company)._algharb_announcement_file(file_id)
        if not notice._algharb_for_classes(children.filtered(lambda c: c.state == "enrolled").class_id):
            raise UserError(self.env._("This file no longer exists."))
        return {"name": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw or b"").decode()}

    @api.model
    def algharb_parent_home(self):
        result = super().algharb_parent_home()
        guardian, children, company = self._algharb_parent()
        today = fields.Date.context_today(self)
        classes = children.filtered(lambda c: c.state == "enrolled").class_id
        result["homework_due"] = self.env["algharb.school.diary"].sudo().search_count([
            ("class_id", "in", classes.ids), ("homework", "!=", False),
            ("due_date", ">=", today), ("due_date", "<=", today + timedelta(days=7))])
        result["unread"] = self.env["algharb.school.message"].sudo().search_count([
            ("company_id", "=", company.id), ("guardian_id", "=", guardian.id), ("author", "=", "school"),
            ("read_by_family", "=", False)])
        result["news"] = self._algharb_notices(children, company, limit=3)
        return result

    @api.model
    def algharb_parent_diary(self, student_id, week=None):
        """A child's class diary for one school week and the homework still to do."""
        child = self._algharb_child(student_id)
        day = fields.Date.to_date(week) if week else fields.Date.context_today(self)
        start, end = week_of(day)
        Diary = self.env["algharb.school.diary"].sudo()
        Student = self.env["algharb.student"].sudo()
        cls = child.class_id
        today = fields.Date.context_today(self)
        entries = Diary.search([("class_id", "=", cls.id), ("date", ">=", start), ("date", "<=", end)],
                               order="date, subject_id") if cls else Diary
        homework = Diary.search([("class_id", "=", cls.id), ("due_date", ">=", today), ("homework", "!=", False)],
                                order="due_date, subject_id", limit=40) if cls else Diary
        return {
            "id": child.id, "name": child.name, "class_name": cls.name or "", "week_start": _ds(start),
            "week_end": _ds(end), "today": _ds(today),
            "entries": [Student._algharb_diary_row(e) for e in entries],
            "homework": [Student._algharb_diary_row(e) for e in homework],
            # Tests and exams of the coming weeks, so the family can help revise.
            "exams": [Student._algharb_exam_row(e) for e in self.env["algharb.school.exam"].sudo().search(
                [("class_id", "=", cls.id), ("date", ">=", today), ("date", "<=", fields.Date.add(today, days=45))],
                limit=40)] if cls else [],
            # Lessons of the coming two weeks changed because their teacher is away.
            "changes": [{"date": _ds(c.date), "start": format_time(c.start), "end": format_time(c.end),
                         "subject_name": c.subject_id.name, "state": c.state}
                        for c in self.env["algharb.school.cover"].sudo().search(
                            [("class_id", "=", cls.id), ("date", ">=", today), ("date", "<=", fields.Date.add(today, days=14))])]
            if cls else [],
            # Holidays, school breaks, closures and events of the coming two months.
            "calendar": Student._algharb_calendar_upcoming(cls.level_id, days=60, limit=8) if cls else [],
        }

    @api.model
    def algharb_parent_messages(self):
        """The school's announcements for the family's children and the family's conversation with the office
        (the school's messages are marked read)."""
        guardian, children, company = self._algharb_parent()
        Message = self.env["algharb.school.message"].sudo()
        msgs = Message.search([("company_id", "=", company.id), ("guardian_id", "=", guardian.id)])
        msgs.filtered(lambda m: m.author == "school" and not m.read_by_family).write({"read_by_family": True})
        Student = self.env["algharb.student"].sudo()
        return {
            "school": company.name, "announcements": self._algharb_notices(children, company),
            "messages": [Student._algharb_message_row(m) for m in msgs],
            "children": [{"id": c.id, "name": c.name} for c in children if c.state == "enrolled"],
        }

    @api.model
    def algharb_parent_message_send(self, body, student_id=None):
        guardian, children, company = self._algharb_parent()
        body = str(body or "").replace("\r\n", "\n").strip()[:4000]
        if not body:
            raise UserError(self.env._("Write the message."))
        child = children.filtered(lambda c: c.id == int(student_id or 0)) if student_id else children.browse()
        Message = self.env["algharb.school.message"].sudo()
        recent = Message.search_count([("guardian_id", "=", guardian.id), ("author", "=", "family"),
                                       ("create_date", ">=", fields.Datetime.now() - timedelta(hours=1))])
        if recent >= 20:
            raise UserError(self.env._("Too many messages in the last hour: please call the school."))
        msg = Message.create({"company_id": company.id, "guardian_id": guardian.id, "student_id": child.id or False,
                              "author": "family", "body": body, "read_by_family": True,
                              "author_id": self.env.uid})
        if company.email:
            env = self.with_context(lang=company.partner_id.lang or self.env.lang or "en_US").env
            html = Markup("<p>%s</p><div style=\"white-space:pre-line\" dir=\"auto\">%s</div>") % (
                env._("%(family)s wrote to the school%(about)s:", family=guardian.name,
                      about=f" ({child.name})" if child else ""), body)
            self.env["mail.mail"].sudo().create({
                "subject": env._("Message from the family %s", guardian.name), "email_to": company.email,
                "email_from": company.email, "body_html": html, "auto_delete": True})
        return {"message": self.env["algharb.student"].sudo()._algharb_message_row(msg)}
