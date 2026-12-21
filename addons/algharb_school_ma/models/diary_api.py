import re
from datetime import timedelta

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from .school_api import _date, _ds
from .teachers_api import STAFF, TEACHER

MANAGER = "algharb_school_ma.group_school_manager"
SHORT = {"ar_001": "ar", "fr_FR": "fr", "en_US": "en"}


def week_of(day):
    """Monday and Saturday of the school week of a day (Sunday belongs to the week before)."""
    monday = day - timedelta(days=day.weekday())
    return monday, monday + timedelta(days=5)


def _clean(value, limit):
    text = str(value or "").replace("\r\n", "\n").strip()
    return text[:limit]


class AlgharbStudent(models.Model):
    """Web frontend API: the class diary (lessons and homework), announcements to families and the
    conversations between families and the school's office."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ class diary

    @api.model
    def _algharb_diary_row(self, entry):
        return {"id": entry.id, "date": _ds(entry.date), "subject_id": entry.subject_id.id,
                "subject_name": entry.subject_id.name, "content": entry.content or "", "homework": entry.homework or "",
                "due_date": _ds(entry.due_date), "teacher_name": entry.teacher_id.name or entry.author_id.name or "",
                "class_id": entry.class_id.id, "class_name": entry.class_id.name}

    @api.model
    def _algharb_diary_subjects(self, cls, teacher):
        """The class's subjects, and those the user may write in (all for office staff)."""
        subjects = self.env["algharb.school.subject"].sudo().search([("level_id", "=", cls.level_id.id)])
        assignments = cls.sudo().assignment_ids
        mine = set(assignments.filtered(lambda a: a.teacher_id == teacher).subject_id.ids) if teacher else set(subjects.ids)
        return [{"id": s.id, "name": s.name, "editable": s.id in mine,
                 "teacher_name": assignments.filtered(lambda a, s=s: a.subject_id == s)[:1].teacher_id.name or ""}
                for s in subjects]

    @api.model
    def algharb_school_diary(self, class_id, week=None):
        """One school week of a class's diary, the homework still to do and the timetable to fill it from."""
        cls, teacher = self._algharb_teaching(class_id)
        day = _date(self.env, week, self.env._("The week")) or fields.Date.context_today(self)
        start, end = week_of(day)
        Diary = self.env["algharb.school.diary"].sudo()
        entries = Diary.search([("class_id", "=", cls.id), ("date", ">=", start), ("date", "<=", end)],
                               order="date, subject_id")
        today = fields.Date.context_today(self)
        homework = Diary.search([("class_id", "=", cls.id), ("due_date", ">=", today), ("homework", "!=", False)],
                                order="due_date, subject_id", limit=40)
        slots = cls.sudo().slot_ids
        return {
            "class": self._algharb_class_row(cls), "week_start": _ds(start), "week_end": _ds(end),
            "today": _ds(today), "closed": cls.year_id.state == "closed",
            "teacher": bool(teacher), "subjects": self._algharb_diary_subjects(cls, teacher),
            "entries": [self._algharb_diary_row(e) for e in entries],
            "homework": [self._algharb_diary_row(e) for e in homework],
            "slots": [{"weekday": s.weekday, "subject_id": s.subject_id.id, "start": s.start}
                      for s in slots.sorted(lambda s: (s.weekday, s.start))],
        }

    @api.model
    def algharb_school_diary_save(self, vals):
        """Writes the lesson and homework of a class, subject and day (replacing that day's entry); empty
        content and homework remove it."""
        cls, teacher = self._algharb_teaching(vals.get("class_id"), vals.get("subject_id") or -1)
        if cls.year_id.state == "closed":
            raise UserError(self.env._("The school year %s is closed.", cls.year_id.name))
        subject = self.env["algharb.school.subject"].sudo().browse(int(vals.get("subject_id") or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        day = _date(self.env, vals.get("date"), self.env._("The lesson date"), required=True)
        if not cls.year_id.date_start <= day <= cls.year_id.date_end:
            raise UserError(self.env._("The lesson date is outside the school year."))
        due = _date(self.env, vals.get("due_date"), self.env._("The due date"))
        content, homework = _clean(vals.get("content"), 4000), _clean(vals.get("homework"), 4000)
        if due and not homework:
            raise UserError(self.env._("Write the homework due on that date."))
        if homework and not due:
            raise UserError(self.env._("Choose when the homework is due."))
        off = due and self.env["algharb.school.calendar"]._algharb_closed_on(due, cls.level_id)
        if off:
            raise UserError(self.env._("No school on the due date (%s): choose a school day.", off))
        Diary = self.env["algharb.school.diary"].sudo()
        entry = Diary.search([("class_id", "=", cls.id), ("subject_id", "=", subject.id), ("date", "=", day)], limit=1)
        if not content and not homework:
            entry.unlink()
            return {"entry": None}
        data = {"content": content or False, "homework": homework or False, "due_date": due or False,
                "author_id": self.env.uid}
        if teacher:
            data["teacher_id"] = teacher.id
        elif not entry.teacher_id:
            data["teacher_id"] = cls.sudo().assignment_ids.filtered(lambda a: a.subject_id == subject)[:1].teacher_id.id
        if entry:
            entry.write(data)
        else:
            entry = Diary.create({**data, "company_id": cls.company_id.id, "class_id": cls.id,
                                  "subject_id": subject.id, "date": day})
        return {"entry": self._algharb_diary_row(entry)}

    @api.model
    def algharb_school_diary_delete(self, entry_id):
        entry = self.env["algharb.school.diary"].sudo().browse(int(entry_id or 0)).exists()
        if not entry or entry.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        self._algharb_teaching(entry.class_id.id, entry.subject_id.id)
        if entry.class_id.year_id.state == "closed":
            raise UserError(self.env._("The school year %s is closed.", entry.class_id.year_id.name))
        entry.unlink()
        return True

    # ------------------------------------------------------------------ announcements

    @api.model
    def _algharb_staff_or_teacher(self):
        if self.env.user.has_group(STAFF):
            return None
        if self.env.user.has_group(TEACHER):
            return self._algharb_me()
        raise AccessError(self.env._("Only the school's staff can use this screen."))

    @api.model
    def _algharb_announcement_row(self, notice):
        return {"id": notice.id, "title": notice.title, "body": notice.body, "audience": notice.audience,
                "target": notice._algharb_targets(), "class_ids": notice.class_ids.ids, "level_ids": notice.level_ids.ids,
                "date": fields.Datetime.to_string(notice.create_date) if notice.create_date else None,
                "author": notice.teacher_id.name or notice.author_id.name or "", "emailed": notice.emailed,
                "email_pending": notice.email_pending, "mine": notice.author_id == self.env.user}

    @api.model
    def algharb_school_announcements(self):
        teacher = self._algharb_staff_or_teacher()
        Notice = self.env["algharb.school.announcement"].sudo()
        company = self.env.company
        year = self.env["algharb.school.year"]._current()
        domain = [("company_id", "=", company.id)]
        if teacher:
            domain += ["|", ("author_id", "=", self.env.uid), ("audience", "=", "school")]
            classes = (teacher.assignment_ids.filtered(lambda a: a.year_id == year).class_id
                       | self.env["algharb.school.class"].sudo().search([("main_teacher_id", "=", teacher.id),
                                                                       ("year_id", "=", year.id)])) if year else []
            levels = []
        else:
            classes = year.class_ids if year else []
            levels = self.env["algharb.school.level"].search([("company_id", "=", company.id)])
        return {
            "announcements": [self._algharb_announcement_row(n) for n in Notice.search(domain, limit=100)],
            "classes": [{"id": c.id, "name": c.name} for c in classes],
            "levels": [{"id": lv.id, "name": lv.name} for lv in levels],
            "year": self._algharb_year_row(year) if year else None, "whole_school": not teacher,
        }

    @api.model
    def _algharb_ids(self, vals, many, one):
        """Record ids sent as a list (`many`) or, from older callers, a single id (`one`)."""
        raw = vals.get(many)
        if raw is None or raw is False:
            raw = [vals.get(one)] if vals.get(one) else []
        if not isinstance(raw, (list, tuple)):
            raw = [raw]
        ids = []
        for value in raw:
            try:
                value = int(value)
            except (TypeError, ValueError):
                continue
            if value > 0 and value not in ids:
                ids.append(value)
        return ids[:100]

    @api.model
    def algharb_school_announcement_post(self, vals, link_base=""):
        """Posts a notice to families (in the parents' area): the whole school, some levels or some classes, and, if
        asked, emails it to the families with an email address, once each. Teachers post to the classes they teach
        only. With `files_to_come`, the email waits for the notice's files (algharb_school_announcement_send)."""
        teacher = self._algharb_staff_or_teacher()
        title, body = _clean(vals.get("title"), 120), _clean(vals.get("body"), 4000)
        if not title or not body:
            raise UserError(self.env._("Write the title and the message."))
        audience = vals.get("audience") if vals.get("audience") in ("school", "level", "class") else "school"
        year = self.env["algharb.school.year"]._current()
        data = {"company_id": self.env.company.id, "title": title, "body": body, "audience": audience,
                "year_id": year.id or False, "author_id": self.env.uid, "teacher_id": teacher.id if teacher else False}
        if teacher and audience != "class":
            raise AccessError(self.env._("Teachers post to the classes they teach."))
        if audience == "class":
            ids = self._algharb_ids(vals, "class_ids", "class_id")
            if not ids:
                raise UserError(self.env._("Choose the class."))
            classes = self.env["algharb.school.class"].sudo()
            for class_id in ids:
                classes |= self._algharb_teaching(class_id)[0]
            if len(classes.year_id) > 1:
                raise UserError(self.env._("Choose classes of the same school year."))
            data.update({"class_ids": [(6, 0, classes.ids)], "year_id": classes.year_id.id})
        elif audience == "level":
            ids = self._algharb_ids(vals, "level_ids", "level_id")
            if not ids:
                raise UserError(self.env._("Choose the level."))
            levels = self.env["algharb.school.level"]
            for level_id in ids:
                levels |= self._algharb_get("algharb.school.level", level_id)
            data["level_ids"] = [(6, 0, levels.ids)]
        notice = self.env["algharb.school.announcement"].sudo().create(data)
        if vals.get("email"):
            if vals.get("files_to_come"):
                notice.write({"email_pending": True, "email_link_base": link_base or False})
            else:
                notice.emailed = self._algharb_announcement_email(notice, link_base)
        return {"announcement": self._algharb_announcement_row(notice)}

    @api.model
    def algharb_school_announcement_send(self, announcement_id, link_base=""):
        """Emails a notice held for its files (its author, once its files are sent)."""
        notice = self._algharb_my_announcement(announcement_id)
        if notice.email_pending:
            notice.email_pending = False
            notice.emailed = self._algharb_announcement_email(notice, link_base or notice.email_link_base or "")
        return {"announcement": self._algharb_announcement_row(notice)}

    @api.model
    def _algharb_my_announcement(self, announcement_id, removing=False):
        """A notice of this company that the user may change: its author, or the director."""
        notice = self.env["algharb.school.announcement"].sudo().browse(int(announcement_id or 0)).exists()
        if not notice or notice.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        self._algharb_staff_or_teacher()
        if notice.author_id != self.env.user and not self.env.user.has_group(MANAGER):
            if removing:
                raise AccessError(self.env._("Only its author or the director can remove this announcement."))
            raise AccessError(self.env._("Only its author or the director can change this announcement."))
        return notice

    @api.model
    def _cron_algharb_announcement_emails(self):
        """Emails the notices whose files never all arrived (the author left the page): after 15 minutes."""
        limit = fields.Datetime.now() - timedelta(minutes=15)
        Notice = self.env["algharb.school.announcement"].sudo()
        for notice in Notice.search([("email_pending", "=", True), ("create_date", "<", limit)], limit=200):
            student = self.with_company(notice.company_id).sudo()
            notice.email_pending = False
            notice.emailed = student._algharb_announcement_email(notice, notice.email_link_base or "")

    @api.model
    def _algharb_family_email(self, guardian, subject, lines, link_base="", path="", link_label=None, body_text=None):
        """An email to a family in its language (school name, greeting, lines, optional text block and link)."""
        if not guardian.email:
            return False
        lang = guardian.lang or self.env.lang or "en_US"
        env = self.with_context(lang=lang).env
        company = self.env.company
        rtl = lang.startswith("ar")
        html = Markup('<div dir="%s"><p>%s</p>') % ("rtl" if rtl else "ltr", env._("Hello %(name)s,", name=guardian.name))
        for line in lines(env):
            html += Markup("<p>%s</p>") % line
        if body_text:
            html += Markup('<div dir="auto" style="white-space:pre-line;border-inline-start:3px solid #ccc;'
                           'padding-inline-start:12px">%s</div>') % body_text
        if link_base and re.match(r"^https?://[^\s/]+$", link_base):
            label = link_label(env) if link_label else env._("Open the parents' area")
            html += Markup('<p><a href="%s">%s</a></p>') % (f"{link_base}/{SHORT.get(lang, 'fr')}/parent{path}", label)
        html += Markup("<p>%s</p></div>") % company.name
        self.env["mail.mail"].sudo().create({
            "subject": subject(env), "email_to": guardian.email, "email_from": company.email or False,
            "body_html": html, "auto_delete": True,
        })
        return True

    @api.model
    def _algharb_announcement_email(self, notice, link_base=""):
        """Emails a notice once to each family it reaches; its files are named, to be opened in the parents' area
        (never attached: a family's mailbox is no place for a class's documents)."""
        sent = 0
        files = self.env["ir.attachment"].sudo().search(
            [("res_model", "=", "algharb.school.announcement"), ("res_id", "=", notice.id)], order="id").mapped("name")
        for guardian in notice._algharb_pupils().guardian_id:
            def lines(env):
                out = [env._("A new announcement from %(author)s:", author=notice.teacher_id.name or notice.company_id.name)]
                if files:
                    out.append(env._("Attached files, to open in the parents' area: %s", ", ".join(files)))
                return out
            sent += bool(self._algharb_family_email(
                guardian, lambda env: env._("%(school)s: %(title)s", school=notice.company_id.name, title=notice.title),
                lines, link_base, "/messages", body_text=Markup("<strong>%s</strong>\n%s") % (notice.title, notice.body)))
        return sent

    @api.model
    def algharb_school_announcement_delete(self, announcement_id):
        self._algharb_my_announcement(announcement_id, removing=True).unlink()
        return True

    # ------------------------------------------------------------------ families' messages (office)

    @api.model
    def _algharb_message_row(self, msg):
        return {"id": msg.id, "author": msg.author, "author_name": msg.author_id.name or "", "body": msg.body,
                "date": fields.Datetime.to_string(msg.create_date) if msg.create_date else None,
                "student_name": msg.student_id.name or "",
                "read": msg.read_by_family if msg.author == "school" else msg.read_by_school}

    @api.model
    def _algharb_school_family_partner(self, partner_id):
        partner = self.env["res.partner"].browse(int(partner_id or 0)).exists()
        if not partner or not self.search_count([("guardian_id", "=", partner.id), ("company_id", "=", self.env.company.id)]):
            raise UserError(self.env._("This family is not one of the school's."))
        return partner

    @api.model
    def algharb_school_inbox(self, search=None):
        """Families' conversations with the office, most recent first, with their unread messages."""
        self._algharb_check()
        Message = self.env["algharb.school.message"]
        company = self.env.company
        lasts = Message.browse([last for _g, last in Message._read_group(
            [("company_id", "=", company.id)], ["guardian_id"], ["id:max"])])
        unread = dict(Message._read_group(
            [("company_id", "=", company.id), ("author", "=", "family"), ("read_by_school", "=", False)],
            ["guardian_id"], ["__count"]))
        rows = []
        for msg in lasts.sorted("id", reverse=True):
            g = msg.guardian_id
            if search and search.lower() not in (g.name or "").lower():
                continue
            rows.append({"partner_id": g.id, "name": g.name, "last": msg.body[:160], "last_author": msg.author,
                         "date": fields.Datetime.to_string(msg.create_date), "unread": unread.get(g, 0)})
        return {"threads": rows, "unread": sum(unread.values())}

    @api.model
    def algharb_school_conversation(self, partner_id):
        self._algharb_check()
        partner = self._algharb_school_family_partner(partner_id)
        Message = self.env["algharb.school.message"]
        msgs = Message.search([("company_id", "=", self.env.company.id), ("guardian_id", "=", partner.id)])
        msgs.filtered(lambda m: m.author == "family" and not m.read_by_school).write({"read_by_school": True})
        children = self.search([("guardian_id", "=", partner.id), ("company_id", "=", self.env.company.id)])
        return {"family": {"id": partner.id, "name": partner.name, "phone": partner.phone or "",
                           "email": partner.email or ""},
                "children": [{"id": c.id, "name": c.name, "class_name": c.class_id.name or ""} for c in children],
                "messages": [self._algharb_message_row(m) for m in msgs]}

    @api.model
    def algharb_school_message_send(self, partner_id, body, student_id=None, link_base=""):
        """The office writes to a family: shown in the parents' area and emailed to the guardian."""
        self._algharb_check()
        partner = self._algharb_school_family_partner(partner_id)
        body = _clean(body, 4000)
        if not body:
            raise UserError(self.env._("Write the message."))
        student = self.browse(int(student_id or 0)).exists() if student_id else self.browse()
        if student and student.guardian_id != partner:
            raise UserError(self.env._("This pupil is not one of the family's children."))
        msg = self.env["algharb.school.message"].create({
            "company_id": self.env.company.id, "guardian_id": partner.id, "student_id": student.id or False,
            "author": "school", "body": body, "read_by_school": True})
        self._algharb_family_email(
            partner, lambda env: env._("%(school)s: new message", school=self.env.company.name),
            lambda env: [env._("The school sent you a message:")], link_base, "/messages",
            link_label=lambda env: env._("Answer in the parents' area"), body_text=body)
        return {"message": self._algharb_message_row(msg)}
