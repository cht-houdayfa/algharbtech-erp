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
        """Families whose child waits at a stop (morning) or is on the bus (afternoon) are told once per trip and stop
        when the bus is a few minutes away (its arrival time from the delay seen at the stops it passed, or its
        distance), or 800 m away when that is not known."""
        self.ensure_one()
        position = (self.latitude, self.longitude)
        if not any(position):
            return
        marks = {b.student_id.id: b.state for b in self.boarding_ids}
        skips = self.trip_id._skips_on(self.date)
        alert = self.company_id.algharb_school_bus_alert_minutes or 0
        by_stop = {}
        for child in self._algharb_riders():
            if child.id in skips:
                continue
            mark = marks.get(child.id)
            # Morning: children still waiting at their stop. Afternoon: children on the bus, not yet dropped off.
            if (self.direction == "to_school" and mark) or (self.direction == "home" and mark != "boarded"):
                continue
            stop, planned = self.trip_id._algharb_day_stop(child, self.date)
            coords = stop._algharb_coords() if stop else None
            near = coords and geo.approach(round(geo.distance_m(*position, *coords))) in ("near", "at_stop")
            eta = self._algharb_eta(stop, planned) if stop else None
            if near or (eta is not None and eta <= alert):
                entry = by_stop.setdefault(stop, [self.env["algharb.student"], eta])
                entry[0] |= child
                if eta is not None and (entry[1] is None or eta < entry[1]):
                    entry[1] = eta
        Push = self.env["algharb.push"]
        bus = self.bus_id.name or ""
        morning = self.direction == "to_school"
        for stop, (children, eta) in by_stop.items():
            for guardian, kids in children.grouped("guardian_id").items():
                names = ", ".join(kids.mapped("name"))
                users = guardian._algharb_family_users()
                if not users:
                    continue
                Push._send(users, lambda env, names=names, stop=stop, eta=eta: (
                    env._("The bus is approaching") if morning else env._("The bus is nearly home"),
                    env._("%(bus)s will reach %(stop)s in about %(minutes)s min (%(names)s).", bus=bus,
                          stop=stop.name, minutes=eta, names=names) if eta else
                    env._("%(bus)s is about to reach %(stop)s (%(names)s).", bus=bus, stop=stop.name, names=names),
                ), "/parent/services", tag=f"bus-{self.id}", key=f"bus-near:{self.id}:{stop.id}:{guardian.id}")

    def _algharb_set_mark(self, student, mark, when):
        """The family is told when the crew mark their child on the bus or dropped off (once each per trip), with
        the time it happened (a mark kept on the phone with no network arrives later)."""
        boarding = super()._algharb_set_mark(student, mark, when)
        fresh = mark in ("boarded", "dropped") and boarding and (
            boarding.boarded_at if mark == "boarded" else boarding.dropped_at) == when
        if fresh:
            try:
                with self.env.cr.savepoint():
                    self._algharb_notify_mark(student, mark, when)
            except Exception:  # noqa: BLE001 - the crew's mark is kept whatever happens to the notification
                _logger.exception("Bus boarding notification failed for run %s", self.id)
        return boarding

    def _algharb_notify_mark(self, child, mark, when=None):
        self.ensure_one()
        users = _guardian_users(child)
        if not child or not users:
            return
        stop = self._algharb_stop_for(child)
        minutes = self._algharb_minutes(when or fields.Datetime.now())
        at = format_time(minutes / 60.0)
        name, bus, place = child.name, self.bus_id.name or "", stop.name or ""
        morning = self.direction == "to_school"
        if mark == "boarded":
            title = lambda env: env._("%s is on the bus", name)  # noqa: E731
            body = lambda env: env._("%(name)s got on %(bus)s at %(time)s.", name=name, bus=bus, time=at)  # noqa: E731
        elif morning:
            title = lambda env: env._("%s arrived at school", name)  # noqa: E731
            body = lambda env: env._("%(name)s got off %(bus)s at school at %(time)s.", name=name, bus=bus, time=at)  # noqa: E731
        else:
            title = lambda env: env._("%s was dropped off", name)  # noqa: E731
            body = lambda env: env._("%(name)s got off %(bus)s at %(stop)s at %(time)s.", name=name, bus=bus,
                                     stop=place, time=at)  # noqa: E731
        self.env["algharb.push"]._send(users, lambda env: (title(env), body(env)), "/parent/services",
                                       tag=f"bus-{self.id}-{child.id}", key=f"boarding:{self.id}:{child.id}:{mark}")


class AlgharbSchoolRideChange(models.Model):
    """A family's request to change a trip reaches the office's phones; the office's answer reaches the family."""
    _inherit = "algharb.school.ride.change"

    @api.model_create_multi
    def create(self, vals_list):
        changes = super().create(vals_list)
        asked = changes.filtered(lambda c: c.state == "requested")
        for company, group in asked.grouped("company_id").items():
            office = self.env.ref("algharb_school_ma.group_school_user").sudo().all_user_ids.filtered(
                lambda u, c=company: c in u.company_ids and not u.share)
            for change in group:
                name, day = change.student_id.name, change.date
                self.env["algharb.push"]._send(office, lambda env, name=name, day=day: (
                    env._("Bus change asked"),
                    env._("%(name)s's family asks to change the bus on %(date)s.", name=name, date=format_date(env, day)),
                ), "/school/transport/today", tag="bus-changes", key=f"ride-change:{change.id}:requested")
        return changes

    def write(self, vals):
        res = super().write(vals)
        if vals.get("state") in ("approved", "refused"):
            for change in self.filtered(lambda c: c.source == "family"):
                users = _guardian_users(change.student_id)
                if not users:
                    continue
                name, day, ok = change.student_id.name, change.date, change.state == "approved"
                self.env["algharb.push"]._send(users, lambda env, name=name, day=day, ok=ok: (
                    env._("Bus change approved") if ok else env._("Bus change refused"),
                    env._("%(name)s: the change of %(date)s is approved.", name=name, date=format_date(env, day)) if ok
                    else env._("%(name)s: the change of %(date)s is refused. Open the app for the reason.", name=name,
                               date=format_date(env, day)),
                ), "/parent/services", tag=f"ride-change-{change.id}", key=f"ride-change:{change.id}:{change.state}")
        return res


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
                users = msg.guardian_id._algharb_family_users()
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
                if not guardian._algharb_family_users():
                    continue
                names = ", ".join(kids.mapped("name"))
                Push._send(guardian._algharb_family_users(), lambda env, subject=subject, day=day, names=names: (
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
                    if not guardian._algharb_family_users():
                        continue
                    names = ", ".join(kids.mapped("name"))
                    Push._send(guardian._algharb_family_users(), lambda env, subject=subject, day=day, start=start, names=names: (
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
    return student.guardian_id._algharb_family_users() if student.guardian_id else student.env["res.users"]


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
            users = pupils.guardian_id._algharb_family_users()
            if not users:
                continue
            first, last = entry.date_from, entry.date_to
            Push._send(users, lambda env, entry=entry, first=first, last=last: (
                env._("No school: %s", entry.with_context(lang=env.lang).name),
                env._("No lessons on %s.", format_date(env, first)) if first == last else
                env._("No lessons from %(first)s to %(last)s.", first=format_date(env, first), last=format_date(env, last)),
            ), "/parent/homework", tag=f"calendar-{entry.id}", key=f"calendar:{entry.id}")
        return entries
