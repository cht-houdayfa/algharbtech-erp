import re
from urllib.parse import urlencode

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.school import format_time, parse_time
from .school_api import LANGS, _ds, _num

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
STAFF = "algharb_school_ma.group_school_user"
TEACHER = "algharb_school_ma.group_school_teacher"


class AlgharbStudent(models.Model):
    """Web frontend API: teachers, rooms, teaching assignments, the timetable and the teachers' own area."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ rows

    @api.model
    def _algharb_class_row(self, cls):
        row = super()._algharb_class_row(cls)
        row.update({"main_teacher_id": cls.main_teacher_id.id or None, "room_id": cls.room_id.id or None,
                    "room_name": cls.room_id.name or ""})
        if cls.main_teacher_id:
            row["teacher"] = cls.main_teacher_id.name
        return row

    @api.model
    def _algharb_teacher_login(self, teacher):
        user = teacher.sudo().user_id
        if not user or not user.active:
            return {"state": "none", "login": ""}
        return {"state": "active" if user.login_date else "invited", "login": user.login,
                "last_login": _ds(user.login_date),
                "invite": user.partner_id._algharb_invite_info() if not user.login_date else None}

    @api.model
    def _algharb_teacher_row(self, teacher, year=None):
        assignments = teacher.assignment_ids.filtered(lambda a: not year or a.year_id == year)
        slots = teacher.slot_ids.filtered(lambda s: not year or s.year_id == year)
        return {
            "id": teacher.id, "name": teacher.name, "phone": teacher.phone or "", "email": teacher.email or "",
            "specialty": teacher.specialty or "", "weekly_hours": teacher.weekly_hours or 0, "active": teacher.active,
            "note": teacher.note or "", "assigned": sum(assignments.mapped("hours")),
            "scheduled": round(sum(s.end - s.start for s in slots), 2),
            "classes": sorted(set(assignments.class_id.mapped("name"))), "login": self._algharb_teacher_login(teacher),
        }

    @api.model
    def _algharb_room_row(self, room):
        return {"id": room.id, "name": room.name, "capacity": room.capacity, "active": room.active}

    @api.model
    def _algharb_lesson_row(self, slot):
        return {"id": slot.id, "weekday": slot.weekday, "start": format_time(slot.start), "end": format_time(slot.end),
                "hours": round(slot.end - slot.start, 2),
                "class_id": slot.class_id.id, "class_name": slot.class_id.name, "subject_id": slot.subject_id.id,
                "subject_name": slot.subject_id.name, "teacher_id": slot.teacher_id.id or None,
                "teacher_name": slot.teacher_id.name or "", "room_id": slot.room_id.id or None,
                "room_name": slot.room_id.name or ""}

    @api.model
    def _algharb_assignment_row(self, a):
        scheduled = sum(s.end - s.start for s in a.class_id.slot_ids if s.subject_id == a.subject_id)
        return {"id": a.id, "class_id": a.class_id.id, "class_name": a.class_id.name, "subject_id": a.subject_id.id,
                "subject_name": a.subject_id.name, "teacher_id": a.teacher_id.id, "teacher_name": a.teacher_id.name,
                "hours": a.hours, "scheduled": round(scheduled, 2), "level_name": a.class_id.level_id.name}

    @api.model
    def _algharb_year(self, year_id=None):
        if year_id:
            return self._algharb_get("algharb.school.year", year_id)
        return self.env["algharb.school.year"]._current()

    # ------------------------------------------------------------------ teachers and rooms

    @api.model
    def algharb_school_teachers(self, year_id=None, inactive=False):
        self._algharb_check()
        year = self._algharb_year(year_id)
        domain = [("company_id", "=", self.env.company.id)] + ([] if inactive else [("active", "=", True)])
        teachers = self.env["algharb.school.teacher"].with_context(active_test=False).search(domain)
        rooms = self.env["algharb.school.room"].with_context(active_test=False).search(
            [("company_id", "=", self.env.company.id)])
        return {"year": self._algharb_year_row(year) if year else None,
                "teachers": [self._algharb_teacher_row(t, year) for t in teachers],
                "rooms": [self._algharb_room_row(r) for r in rooms],
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_teacher_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Enter the teacher's name."))
        email = (vals.get("email") or "").strip().lower()
        if email and not EMAIL.match(email):
            raise UserError(self.env._("The email address is not valid."))
        data = {"name": name, "phone": (vals.get("phone") or "").strip() or False, "email": email or False,
                "specialty": (vals.get("specialty") or "").strip() or False,
                "weekly_hours": _num(self.env, vals.get("weekly_hours") or 0, self.env._("Weekly hours"), 60),
                "note": (vals.get("note") or "").strip() or False}
        if vals.get("id"):
            teacher = self._algharb_get("algharb.school.teacher", vals["id"])
            active = bool(vals.get("active", True))
            if not active and teacher.active:
                self._algharb_teacher_revoke(teacher)
            teacher.write({**data, "active": active})
        else:
            teacher = self.env["algharb.school.teacher"].create({**data, "company_id": self.env.company.id})
        return self._algharb_teacher_row(teacher, self._algharb_year())

    @api.model
    def algharb_school_teacher_detail(self, teacher_id, year_id=None):
        self._algharb_check()
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        year = self._algharb_year(year_id)
        assignments = teacher.assignment_ids.filtered(lambda a: a.year_id == year)
        classes = year.class_ids if year else self.env["algharb.school.class"]
        subjects = self.env["algharb.school.subject"].search([("level_id", "in", classes.level_id.ids)])
        return {
            "teacher": self._algharb_teacher_row(teacher, year),
            "year": self._algharb_year_row(year) if year else None,
            "years": [self._algharb_year_row(y) for y in self.env["algharb.school.year"].search(
                [("company_id", "=", self.env.company.id)])],
            "assignments": [self._algharb_assignment_row(a) for a in assignments],
            "lessons": [self._algharb_lesson_row(s) for s in teacher.slot_ids.filtered(lambda s: s.year_id == year)],
            "classes": [{"id": c.id, "name": c.name, "level_id": c.level_id.id,
                         "subjects": [{"id": s.id, "name": s.name, "teacher": next(
                             (a.teacher_id.name for a in c.assignment_ids if a.subject_id == s), "")}
                             for s in subjects if s.level_id == c.level_id]} for c in classes],
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
        }

    @api.model
    def algharb_school_room_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Give the room a name."))
        data = {"name": name, "capacity": int(_num(self.env, vals.get("capacity") or 0, self.env._("Seats"), 1000))}
        Room = self.env["algharb.school.room"].with_context(active_test=False)
        duplicate = Room.search_count([("company_id", "=", self.env.company.id), ("name", "=", name),
                                       ("id", "!=", int(vals.get("id") or 0))])
        if duplicate:
            raise UserError(self.env._("This room already exists."))
        if vals.get("id"):
            room = self._algharb_get("algharb.school.room", vals["id"])
            room.write({**data, "active": bool(vals.get("active", True))})
        else:
            room = Room.create({**data, "company_id": self.env.company.id})
        return self._algharb_room_row(room)

    @api.model
    def algharb_school_setup(self, year_id=None):
        result = super().algharb_school_setup(year_id)
        company = [("company_id", "=", self.env.company.id)]
        result["teachers"] = [{"id": t.id, "name": t.name} for t in self.env["algharb.school.teacher"].search(company)]
        result["rooms"] = [{"id": r.id, "name": r.name} for r in self.env["algharb.school.room"].search(company)]
        return result

    @api.model
    def algharb_school_class_save(self, vals):
        row = super().algharb_school_class_save(vals)
        cls = self._algharb_get("algharb.school.class", row["id"])
        extra = {}
        if "main_teacher_id" in vals:
            teacher = vals.get("main_teacher_id") and self._algharb_get("algharb.school.teacher", vals["main_teacher_id"])
            extra["main_teacher_id"] = teacher.id if teacher else False
        if "room_id" in vals:
            room = vals.get("room_id") and self._algharb_get("algharb.school.room", vals["room_id"])
            extra["room_id"] = room.id if room else False
        if extra:
            cls.write(extra)
        return self._algharb_class_row(cls)

    # ------------------------------------------------------------------ assignments

    @api.model
    def algharb_school_assignment_save(self, vals):
        """Gives a subject of a class to a teacher (replacing the previous one, whose lessons pass to the new one)."""
        self._algharb_check(manager=True)
        cls = self._algharb_get("algharb.school.class", vals.get("class_id"))
        subject = self.env["algharb.school.subject"].browse(int(vals.get("subject_id") or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        teacher = self._algharb_get("algharb.school.teacher", vals.get("teacher_id"))
        if cls.year_id.state == "closed":
            raise UserError(self.env._("This school year is closed."))
        hours = _num(self.env, vals.get("hours") or 0, self.env._("Hours per week"), 40)
        Assignment = self.env["algharb.school.assignment"]
        assignment = Assignment.search([("class_id", "=", cls.id), ("subject_id", "=", subject.id)], limit=1)
        if assignment:
            assignment.write({"teacher_id": teacher.id, "hours": hours})
        else:
            assignment = Assignment.create({"class_id": cls.id, "subject_id": subject.id, "teacher_id": teacher.id,
                                            "hours": hours})
        lessons = cls.slot_ids.filtered(lambda s: s.subject_id == subject and s.teacher_id != teacher)
        if lessons:
            lessons.write({"teacher_id": teacher.id})  # a clash with the teacher's other lessons is refused
        return self._algharb_assignment_row(assignment)

    @api.model
    def algharb_school_assignment_delete(self, assignment_id):
        self._algharb_check(manager=True)
        assignment = self._algharb_get("algharb.school.assignment", assignment_id)
        lessons = assignment.class_id.slot_ids.filtered(
            lambda s: s.subject_id == assignment.subject_id and s.teacher_id == assignment.teacher_id)
        lessons.write({"teacher_id": False})
        assignment.unlink()
        return True

    # ------------------------------------------------------------------ timetable

    @api.model
    def algharb_school_timetable(self, year_id=None, class_id=None, teacher_id=None, room_id=None):
        """The week of a class (by default the year's first), of a teacher or of a room."""
        self._algharb_check()
        year = self._algharb_year(year_id)
        Slot = self.env["algharb.school.slot"]
        classes = year.class_ids if year else self.env["algharb.school.class"]
        view, cls, teacher, room = "class", None, None, None
        if teacher_id:
            view, teacher = "teacher", self._algharb_get("algharb.school.teacher", teacher_id)
            slots = Slot.search([("year_id", "=", year.id), ("teacher_id", "=", teacher.id)])
        elif room_id:
            view, room = "room", self._algharb_get("algharb.school.room", room_id)
            slots = Slot.search([("year_id", "=", year.id), ("room_id", "=", room.id)])
        else:
            cls = self._algharb_get("algharb.school.class", class_id) if class_id else classes[:1]
            slots = cls.slot_ids if cls else Slot
        result = {
            "year": self._algharb_year_row(year) if year else None,
            "years": [self._algharb_year_row(y) for y in self.env["algharb.school.year"].search(
                [("company_id", "=", self.env.company.id)])],
            "view": view, "class_id": cls.id if cls else None, "teacher_id": teacher.id if teacher else None,
            "room_id": room.id if room else None,
            "classes": [{"id": c.id, "name": c.name, "level_name": c.level_id.name} for c in classes],
            "teachers": [{"id": t.id, "name": t.name} for t in self.env["algharb.school.teacher"].search(
                [("company_id", "=", self.env.company.id)])],
            "rooms": [{"id": r.id, "name": r.name} for r in self.env["algharb.school.room"].search(
                [("company_id", "=", self.env.company.id)])],
            "lessons": [self._algharb_lesson_row(s) for s in slots],
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
            "closed": bool(year) and year.state == "closed",
        }
        if cls:
            subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
            assignments = {a.subject_id.id: a for a in cls.assignment_ids}
            result["class"] = self._algharb_class_row(cls)
            result["subjects"] = [{
                "id": s.id, "name": s.name, "coefficient": s.coefficient,
                "teacher_id": assignments[s.id].teacher_id.id if s.id in assignments else None,
                "teacher_name": assignments[s.id].teacher_id.name if s.id in assignments else "",
                "assignment_id": assignments[s.id].id if s.id in assignments else None,
                "hours": assignments[s.id].hours if s.id in assignments else 0,
                "scheduled": round(sum(x.end - x.start for x in cls.slot_ids if x.subject_id == s), 2),
            } for s in subjects]
        if teacher:
            result["teacher"] = self._algharb_teacher_row(teacher, year)
        return result

    @api.model
    def algharb_school_slot_save(self, vals):
        """Adds or moves a lesson. The teacher defaults to the subject's teacher in the class, the room to the class's."""
        self._algharb_check(manager=True)
        cls = self._algharb_get("algharb.school.class", vals.get("class_id"))
        if cls.year_id.state == "closed":
            raise UserError(self.env._("This school year is closed."))
        subject = self.env["algharb.school.subject"].browse(int(vals.get("subject_id") or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        weekday = str(vals.get("weekday", ""))
        if weekday not in ("0", "1", "2", "3", "4", "5"):
            raise UserError(self.env._("Choose the day of the lesson."))
        start, end = parse_time(vals.get("start")), parse_time(vals.get("end"))
        if start is None or end is None:
            raise UserError(self.env._("Enter the hours as 08:30."))
        if "teacher_id" in vals:
            teacher = vals.get("teacher_id") and self._algharb_get("algharb.school.teacher", vals["teacher_id"])
        else:
            teacher = cls.assignment_ids.filtered(lambda a: a.subject_id == subject).teacher_id
        if "room_id" in vals:
            room = vals.get("room_id") and self._algharb_get("algharb.school.room", vals["room_id"])
        else:
            room = cls.room_id
        data = {"class_id": cls.id, "subject_id": subject.id, "weekday": weekday, "start": start, "end": end,
                "teacher_id": teacher.id if teacher else False, "room_id": room.id if room else False}
        if vals.get("id"):
            slot = self._algharb_get("algharb.school.slot", vals["id"])
            slot.write(data)
        else:
            slot = self.env["algharb.school.slot"].create(data)
        return self._algharb_lesson_row(slot)

    @api.model
    def algharb_school_slot_delete(self, slot_id):
        self._algharb_check(manager=True)
        slot = self._algharb_get("algharb.school.slot", slot_id)
        if slot.year_id.state == "closed":
            raise UserError(self.env._("This school year is closed."))
        slot.unlink()
        return True

    # ------------------------------------------------------------------ teachers' logins

    @api.model
    def algharb_school_teacher_invite(self, teacher_id, email=None, lang="fr", link_base=""):
        """Gives the teacher a login to the teachers' area and emails a link to choose a password.
        A colleague who already has a login (e.g. the director who also teaches) keeps it and gains the area."""
        self._algharb_check(manager=True)
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        email = (email or teacher.email or "").strip().lower()
        if not EMAIL.match(email):
            raise UserError(self.env._("Enter the teacher's email address."))
        lang = lang if lang in LANGS else "fr"
        Users = self.env["res.users"].sudo().with_context(active_test=False)
        group = self.env.ref(TEACHER)
        company = self.env.company
        user = teacher.sudo().user_id or Users.search([("login", "=ilike", email)], limit=1)
        if user and user.share:
            raise UserError(self.env._("This email address belongs to a parent's account."))
        other = self.env["algharb.school.teacher"].sudo().search(
            [("user_id", "=", user.id), ("id", "!=", teacher.id)], limit=1) if user else None
        if other:
            raise UserError(self.env._("This login already belongs to another teacher."))
        if user and user.login.lower() != email and Users.search_count([("login", "=ilike", email), ("id", "!=", user.id)]):
            raise UserError(self.env._("This email address is already used by another account."))
        if user:
            vals = {"active": True, "group_ids": [(4, group.id)], "company_ids": [(4, company.id)]}
            if not user.login_date:
                vals["login"] = email
            user.write(vals)
        else:
            odoo_lang = LANGS[lang] if self.env["res.lang"]._lang_get(LANGS[lang]) else self.env.lang
            user = Users.with_context(no_reset_password=True).create({
                "name": teacher.name, "login": email, "email": email, "lang": odoo_lang,
                "company_id": company.id, "company_ids": [(6, 0, [company.id])],
                "group_ids": [(6, 0, [self.env.ref("base.group_user").id, group.id])],
            })
        teacher.write({"user_id": user.id, "email": teacher.email or email})
        url = ""
        if not user.login_date:
            url = f"{link_base}/{lang}/invite?{urlencode({'token': user.partner_id._algharb_invite_token()})}"
        self._algharb_teacher_invite_email(user, url, link_base, lang)
        return {"url": url, "emailed": True, "teacher": self._algharb_teacher_row(teacher, self._algharb_year())}

    @api.model
    def _algharb_teacher_invite_email(self, user, url, link_base, lang):
        user = user.with_context(lang=user.lang)
        env = user.env
        company = self.env.company
        rtl = (user.lang or "").startswith("ar")
        link = url or f"{link_base}/{lang}/login"
        body = Markup('<div dir="%s"><p>%s</p><p>%s</p><p><a href="%s">%s</a></p><p>%s</p></div>') % (
            "rtl" if rtl else "ltr",
            env._("Hello %(name)s,", name=user.name),
            env._("%(school)s opens its teachers' area to you: your timetable, the roll call and the marks of your "
                  "classes.", school=company.name),
            link, env._("Choose your password") if url else env._("Sign in"),
            env._("This link is valid for 6 days.") if url else env._("Sign in with your usual password."),
        )
        self.env["mail.mail"].sudo().create({
            "subject": env._("Teachers' area of %(school)s", school=company.name),
            "email_to": user.email or user.login,
            "email_from": company.email or self.env.user.email or False,
            "body_html": body,
            "auto_delete": True,
        })

    @api.model
    def _algharb_teacher_revoke(self, teacher):
        user = teacher.sudo().user_id
        if not user:
            return
        group = self.env.ref(TEACHER)
        if user.has_group(STAFF):
            user.write({"group_ids": [(3, group.id)]})  # office staff keep their own access
        else:
            self.env["res.users.apikeys"].sudo().search([("user_id", "=", user.id)])._remove()
            user.write({"active": False})
        teacher.sudo().user_id = False

    @api.model
    def algharb_school_teacher_invite_cancel(self, teacher_id):
        """The teacher's invitation link stops working; the login stays (a new link can be sent)."""
        self._algharb_check(manager=True)
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        teacher.sudo().user_id.partner_id._algharb_invite_cancel()
        return {"teacher": self._algharb_teacher_row(teacher, self._algharb_year())}

    @api.model
    def algharb_school_teacher_revoke(self, teacher_id):
        """Closes the teacher's access to the teachers' area at once (keys included)."""
        self._algharb_check(manager=True)
        teacher = self._algharb_get("algharb.school.teacher", teacher_id)
        self._algharb_teacher_revoke(teacher)
        return {"teacher": self._algharb_teacher_row(teacher, self._algharb_year())}

    # ------------------------------------------------------------------ the teachers' area

    @api.model
    def _algharb_me(self):
        """The teacher record of the signed-in user in the current school."""
        teacher = self.env["algharb.school.teacher"].search(
            [("user_id", "=", self.env.uid), ("company_id", "=", self.env.company.id)], limit=1)
        if not teacher or not self.env.user.has_group(TEACHER):
            raise AccessError(self.env._("Only the school's teachers can use this screen."))
        return teacher

    @api.model
    def _algharb_teaching(self, class_id, subject_id=None):
        """The class, if the user is office staff or teaches it (the subject, when given). Returns (class, teacher)."""
        if self.env.user.has_group(STAFF):
            return self._algharb_class(class_id), None
        teacher = self._algharb_me()
        cls = self.env["algharb.school.class"].sudo().browse(int(class_id or 0)).exists()
        if not cls or cls.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        mine = cls.assignment_ids.filtered(lambda a: a.teacher_id == teacher)
        if subject_id:
            allowed = bool(mine.filtered(lambda a: a.subject_id.id == int(subject_id)))
        else:
            allowed = bool(mine) or cls.main_teacher_id == teacher
        if not allowed:
            raise AccessError(self.env._("You do not teach this class."))
        return self._algharb_class(cls.id), teacher

    @api.model
    def algharb_teacher_home(self, date=None):
        """The teachers' area: today's lessons (with the roll call to take), the week and the classes taught."""
        teacher = self._algharb_me()
        day = fields.Date.to_date(date) if date else fields.Date.context_today(self)
        year = self.env["algharb.school.year"]._current(day)
        slots = teacher.slot_ids.filtered(lambda s: s.year_id == year) if year else teacher.slot_ids.browse()
        weekday = str(day.weekday())
        Class = self.env["algharb.school.class"]
        classes = (teacher.assignment_ids.filtered(lambda a: a.year_id == year).class_id
                   | Class.search([("main_teacher_id", "=", teacher.id), ("year_id", "=", year.id)])) if year else Class
        rolls = self.env["algharb.school.roll"].search([("class_id", "in", classes.ids), ("date", "=", day)])
        taken = set(rolls.class_id.ids)
        return {
            "teacher": {"id": teacher.id, "name": teacher.name},
            "school": self.env.company.name, "date": _ds(day), "weekday": weekday,
            "year": self._algharb_year_row(year) if year else None,
            "closed": bool(year) and year.state == "closed",
            "day_off": self.env["algharb.school.calendar"]._algharb_closed_on(day, classes.level_id if len(classes.level_id) == 1 else self.env["algharb.school.level"]),
            "today": [{**self._algharb_lesson_row(s), "roll_taken": s.class_id.id in taken}
                      for s in slots if s.weekday == weekday
                      and not self.env["algharb.school.calendar"]._algharb_closed_on(day, s.class_id.level_id)],
            "upcoming": self._algharb_calendar_upcoming(classes.level_id, days=45, limit=4),
            "lessons": [self._algharb_lesson_row(s) for s in slots],
            "hours": round(sum(s.end - s.start for s in slots), 2),
            "classes": [{
                "id": c.id, "name": c.name, "level_name": c.level_id.name, "pupils": c.student_count,
                "main": c.main_teacher_id == teacher, "roll_taken": c.id in taken,
                "subjects": [{"id": a.subject_id.id, "name": a.subject_id.name, "hours": a.hours}
                             for a in c.assignment_ids if a.teacher_id == teacher],
            } for c in classes.sorted(lambda c: (c.level_id.sequence, c.name))],
            "features": {"observations": self._algharb_feature_on("observations"),
                         "competencies": self._algharb_feature_on("competencies")},
        }
