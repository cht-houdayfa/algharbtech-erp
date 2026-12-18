import logging

from odoo import api, fields, models
from odoo.tools import format_date

from odoo.addons.algharb_school_ma.lib import geo
from odoo.addons.algharb_school_ma.lib.school import format_time

_logger = logging.getLogger(__name__)


class AlgharbSchoolRun(models.Model):
    """Tells the families when their child's bus is approaching their stop (once per trip and stop)."""
    _inherit = "algharb.school.run"

    def _algharb_add_points(self, points):
        res = super()._algharb_add_points(points)
        if self.state == "running" and self.position_at:
            try:
                with self.env.cr.savepoint():
                    self._algharb_notify_approaching()
            except Exception:  # noqa: BLE001 - a notification must never lose the bus's position
                _logger.exception("Bus approaching notification failed for run %s", self.id)
        return res

    def _algharb_notify_approaching(self):
        self.ensure_one()
        position = (self.latitude, self.longitude)
        if not any(position):
            return
        marks = {b.student_id.id: b.state for b in self.boarding_ids}
        skips = self.trip_id._skips_on(self.date)
        by_stop = {}
        for child in self._algharb_riders():
            if child.id in skips:
                continue
            mark = marks.get(child.id)
            # Morning: children still waiting at their stop. Afternoon: children on the bus, not yet dropped off.
            if (self.direction == "to_school" and mark) or (self.direction == "home" and mark != "boarded"):
                continue
            stop = self._algharb_stop_of(child, self.direction)
            coords = stop._algharb_coords() if stop else None
            if coords and geo.approach(round(geo.distance_m(*position, *coords))) in ("near", "at_stop"):
                by_stop.setdefault(stop, self.env["algharb.student"])
                by_stop[stop] |= child
        Push = self.env["algharb.push"]
        bus = self.bus_id.name or ""
        for stop, children in by_stop.items():
            for guardian, kids in children.grouped("guardian_id").items():
                names = ", ".join(kids.mapped("name"))
                users = guardian.user_ids
                if not users:
                    continue
                morning = self.direction == "to_school"
                Push._send(users, lambda env, names=names, stop=stop, morning=morning: (
                    env._("The bus is approaching") if morning else env._("The bus is nearly home"),
                    env._("%(bus)s is about to reach %(stop)s (%(names)s).", bus=bus, stop=stop.name, names=names),
                ), "/parent/services", tag=f"bus-{self.id}", key=f"bus-near:{self.id}:{stop.id}:{guardian.id}")


class AlgharbSchoolMessage(models.Model):
    """A message from the school reaches the family's phones, one from a family the school office's."""
    _inherit = "algharb.school.message"

    @api.model_create_multi
    def create(self, vals_list):
        messages = super().create(vals_list)
        Push = self.env["algharb.push"]
        for msg in messages:
            school = msg.company_id.name or ""
            if msg.author == "school":
                users = msg.guardian_id.user_ids
                # The message itself stays in the app: a phone's lock screen is not private.
                Push._send(users, lambda env, school=school: (
                    school, env._("The school sent you a message.")), "/parent/messages", tag="school-messages")
            else:
                office = self.env.ref("algharb_school_ma.group_school_user").sudo().all_user_ids.filtered(
                    lambda u, c=msg.company_id: c in u.company_ids and not u.share) - msg.author_id
                family = msg.guardian_id.name or ""
                Push._send(office, lambda env, family=family: (
                    env._("Message from a family"), env._("%s wrote to the school.", family)),
                    f"/school/messages/{msg.guardian_id.id}", tag=f"family-{msg.guardian_id.id}")
        return messages


class AlgharbSchoolExam(models.Model):
    """A test planned for the coming weeks reaches the families of the class."""
    _inherit = "algharb.school.exam"

    NOTIFY_DAYS = 30

    @api.model_create_multi
    def create(self, vals_list):
        exams = super().create(vals_list)
        Push = self.env["algharb.push"]
        today = fields.Date.context_today(self)
        for exam in exams.filtered(lambda e: today <= e.date <= fields.Date.add(today, days=self.NOTIFY_DAYS)):
            pupils = self.env["algharb.student"].sudo().search([("class_id", "=", exam.class_id.id), ("state", "=", "enrolled")])
            subject, day = exam.subject_id.name, exam.date
            for guardian, kids in pupils.grouped("guardian_id").items():
                if not guardian.user_ids:
                    continue
                names = ", ".join(kids.mapped("name"))
                Push._send(guardian.user_ids, lambda env, subject=subject, day=day, names=names: (
                    env._("Test planned: %s", subject),
                    env._("%(names)s: %(subject)s test on %(date)s.", names=names, subject=subject, date=format_date(env, day)),
                ), "/parent/homework", tag=f"exam-{exam.id}", key=f"exam:{exam.id}:{guardian.id}")
        return exams


class AlgharbSchoolCover(models.Model):
    """A lesson cancelled because its teacher is away reaches the families of the class; a teacher asked to cover a
    lesson is told on their phone."""
    _inherit = "algharb.school.cover"

    NOTIFY_DAYS = 14

    @api.model_create_multi
    def create(self, vals_list):
        covers = super().create(vals_list)
        covers._algharb_notify()
        return covers

    def write(self, vals):
        res = super().write(vals)
        if "state" in vals or "substitute_id" in vals:
            self._algharb_notify()
        return res

    def _algharb_notify(self):
        Push = self.env["algharb.push"]
        today = fields.Date.context_today(self)
        for cover in self.filtered(lambda c: today <= c.date <= fields.Date.add(today, days=self.NOTIFY_DAYS)):
            subject, day, start = cover.subject_id.name, cover.date, format_time(cover.start)
            if cover.state == "cancelled":
                pupils = self.env["algharb.student"].sudo().search(
                    [("class_id", "=", cover.class_id.id), ("state", "=", "enrolled")])
                for guardian, kids in pupils.grouped("guardian_id").items():
                    if not guardian.user_ids:
                        continue
                    names = ", ".join(kids.mapped("name"))
                    Push._send(guardian.user_ids, lambda env, subject=subject, day=day, start=start, names=names: (
                        env._("Lesson cancelled: %s", subject),
                        env._("%(names)s: no %(subject)s lesson on %(date)s at %(time)s, the teacher is away.",
                              names=names, subject=subject, date=format_date(env, day), time=start),
                    ), "/parent/homework", tag=f"cover-{cover.id}", key=f"cover:{cover.id}:cancelled:{guardian.id}")
            elif cover.state == "covered" and cover.substitute_id.user_id:
                cls = cover.class_id.name
                Push._send(cover.substitute_id.user_id, lambda env, subject=subject, day=day, start=start, cls=cls: (
                    env._("Lesson to cover: %s", cls),
                    env._("You cover %(subject)s with %(cls)s on %(date)s at %(time)s.", subject=subject, cls=cls,
                          date=format_date(env, day), time=start),
                ), "/teacher", tag=f"cover-{cover.id}",
                    key=f"cover:{cover.id}:covered:{cover.substitute_id.id}")


def _guardian_users(student):
    return student.guardian_id.user_ids if student.guardian_id else student.env["res.users"]


class AlgharbSchoolIncident(models.Model):
    """The family is told when the office decides a measure (not when a teacher only reports)."""
    _inherit = "algharb.school.incident"

    def write(self, vals):
        res = super().write(vals)
        if vals.get("state") == "decided":
            for incident in self:
                users = _guardian_users(incident.student_id)
                if users:
                    name = incident.student_id.name
                    self.env["algharb.push"]._send(users, lambda env, name=name: (
                        env._("School life: %s", name),
                        env._("The school has written to you about %s's behaviour. Open the child's page for details.", name),
                    ), f"/parent/child/{incident.student_id.id}", tag=f"incident-{incident.id}",
                        key=f"incident:{incident.id}:{incident.measure}")
        return res


class AlgharbSchoolExit(models.Model):
    _inherit = "algharb.school.exit"

    @api.model_create_multi
    def create(self, vals_list):
        exits = super().create(vals_list)
        for e in exits:
            users = _guardian_users(e.student_id)
            if users:
                name, picked = e.student_id.name, e.picked_by
                self.env["algharb.push"]._send(users, lambda env, name=name, picked=picked: (
                    env._("%s left school", name),
                    env._("%(name)s left school with %(picked)s.", name=name, picked=picked),
                ), f"/parent/child/{e.student_id.id}", tag=f"exit-{e.id}", key=f"exit:{e.id}")
        return exits


class AlgharbSchoolInfirmary(models.Model):
    _inherit = "algharb.school.infirmary"

    @api.model_create_multi
    def create(self, vals_list):
        visits = super().create(vals_list)
        for v in visits:
            users = _guardian_users(v.student_id)
            if users:
                name, complaint = v.student_id.name, v.complaint
                self.env["algharb.push"]._send(users, lambda env, name=name, complaint=complaint: (
                    env._("Infirmary: %s", name),
                    env._("%(name)s was seen at the infirmary (%(complaint)s). Open the child's page for details.",
                          name=name, complaint=complaint),
                ), f"/parent/child/{v.student_id.id}", tag=f"visit-{v.id}", key=f"visit:{v.id}")
        return visits


class AlgharbSchoolCalendar(models.Model):
    """An unplanned closure in the coming two weeks reaches the families it concerns (the official holidays and
    breaks loaded at the start of the year do not)."""
    _inherit = "algharb.school.calendar"

    NOTIFY_DAYS = 14

    @api.model_create_multi
    def create(self, vals_list):
        entries = super().create(vals_list)
        if self.env.context.get("algharb_calendar_load"):
            return entries
        today = fields.Date.context_today(self)
        Push = self.env["algharb.push"]
        for entry in entries.filtered(lambda e: e.kind == "closure"
                                      and today <= e.date_from <= fields.Date.add(today, days=self.NOTIFY_DAYS)):
            domain = [("company_id", "=", entry.company_id.id), ("state", "=", "enrolled")]
            if entry.level_ids:
                domain.append(("class_id.level_id", "in", entry.level_ids.ids))
            pupils = self.env["algharb.student"].sudo().search(domain)
            users = pupils.guardian_id.user_ids
            if not users:
                continue
            first, last = entry.date_from, entry.date_to
            Push._send(users, lambda env, entry=entry, first=first, last=last: (
                env._("No school: %s", entry.with_context(lang=env.lang).name),
                env._("No lessons on %s.", format_date(env, first)) if first == last else
                env._("No lessons from %(first)s to %(last)s.", first=format_date(env, first), last=format_date(env, last)),
            ), "/parent/homework", tag=f"calendar-{entry.id}", key=f"calendar:{entry.id}")
        return entries
