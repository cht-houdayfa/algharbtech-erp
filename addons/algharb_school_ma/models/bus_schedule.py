from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib import bus_plan
from ..lib.school import format_time
from .school_api import _date, _ds

DIRECTIONS = ("to_school", "home")
MAX_SHIFT = 90       # minutes a pupil's own time may differ from their stop's
SKIP_AHEAD_DAYS = 60  # how far ahead a family may say their child will not ride


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_ride_skip_minutes = fields.Integer(
        string="Not Riding: Notice (min)", default=30,
        help="Families may say their child will not take the bus until this many minutes before the trip leaves.")


class AlgharbSchoolRideSkip(models.Model):
    """A child who will not take the bus on a day, one way: said by the family (until shortly before the trip leaves)
    or by the school office. The crew see it on their list, so they do not wait at the stop."""
    _name = "algharb.school.ride.skip"
    _description = "Not Taking the Bus"
    _order = "date, id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    date = fields.Date(string="Date", required=True, index=True)
    direction = fields.Selection([("to_school", "To School"), ("home", "Home")], string="Trip", required=True)
    source = fields.Selection([("family", "Family"), ("school", "School")], string="Said By", required=True,
                              default="school")
    user_id = fields.Many2one("res.users", string="Recorded By", default=lambda self: self.env.user, ondelete="set null")

    _skip_uniq = models.Constraint("UNIQUE(student_id, date, direction)", "Already noted for this day and trip.")


class AlgharbSchoolTripSkips(models.Model):
    _inherit = "algharb.school.trip"

    def _skips_on(self, day):
        """{pupil id: who said it} of the pupils of this trip who will not ride on day."""
        self.ensure_one()
        skips = self.env["algharb.school.ride.skip"].sudo().search([
            ("date", "=", day), ("direction", "=", self.direction), ("company_id", "=", self.company_id.id)])
        return {s.student_id.id: s.source for s in skips}


class AlgharbStudent(models.Model):
    """The pupil's bus week (which trip, at what time, each school day), their own time adjustment, and the days they
    will not ride. Web frontend API for the school office; the parents' area calls the helpers through sudo."""
    _inherit = "algharb.student"

    def _algharb_bus_week(self):
        """[{weekday, to_school, home}] Monday to Saturday: each way the trip's route, stop, time at the stop and
        departure, or None when the pupil has no bus that day."""
        self.ensure_one()
        week = []
        for day in sorted(bus_plan.weekdays(bus_plan.SCHOOL_DAYS)):
            row = {"weekday": day}
            for direction in DIRECTIONS:
                trip = self._algharb_bus_trip(direction, day)
                stop = self.stop_id if direction == "to_school" else self.return_stop_id
                time = trip._pupil_time(self) if trip else None
                row[direction] = {
                    "trip_id": trip.id, "route": trip.route_id.name, "stop": stop.name or "",
                    "time": format_time(time) if time is not None else "",
                    "start": format_time(trip.start) if trip.end > trip.start else "",
                    "special": not trip.is_main,
                } if trip else None
            week.append(row)
        return week

    def _algharb_ride_skips(self, start=None):
        self.ensure_one()
        start = start or fields.Date.context_today(self)
        skips = self.env["algharb.school.ride.skip"].sudo().search([("student_id", "=", self.id), ("date", ">=", start)])
        return [{"id": s.id, "date": _ds(s.date), "direction": s.direction, "source": s.source} for s in skips]

    def _algharb_ride_skip(self, day, direction, cancel=False, family=False):
        """Notes (or cancels) that the pupil will not ride on day, one way or both ("both"). A family must do it
        before the deadline of each trip; the school office at any time."""
        self.ensure_one()
        if direction not in ("both",) + DIRECTIONS:
            raise UserError(self.env._("Choose the trip: morning, afternoon or both."))
        today = self.env["algharb.school.run"]._algharb_today(self.company_id)
        if day < today or day > today + timedelta(days=SKIP_AHEAD_DAYS):
            raise UserError(self.env._("Choose a day between today and the next two months."))
        ways = DIRECTIONS if direction == "both" else (direction,)
        trips = {w: self._algharb_bus_trip(w, day.weekday()) for w in ways}
        trips = {w: t for w, t in trips.items() if t}
        if not trips:
            raise UserError(self.env._("%s has no bus on that day.", self.name))
        closed = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)._algharb_closed_on(day, self.level_id)
        if closed:
            raise UserError(self.env._("No school on that day (%s): there is no bus.", closed))
        Skip = self.env["algharb.school.ride.skip"].sudo()
        now = fields.Datetime.now()
        minutes = self.company_id.algharb_school_ride_skip_minutes
        tz = self.company_id.partner_id.tz or "Africa/Casablanca"
        for way, trip in trips.items():
            if family and now > bus_plan.skip_deadline(day, trip.start if trip.end > trip.start else 0, minutes, tz):
                bus = trip._bus()
                raise UserError(self.env._(
                    "It is too late to change today's %(trip)s online: please call the bus (%(phone)s).",
                    trip=dict(trip._fields["direction"]._description_selection(self.env))[way],
                    phone=bus.driver_phone or self.company_id.phone or ""))
            current = Skip.search([("student_id", "=", self.id), ("date", "=", day), ("direction", "=", way)])
            if cancel:
                current.unlink()
            elif not current:
                Skip.create({"student_id": self.id, "date": day, "direction": way,
                             "source": "family" if family else "school", "user_id": self.env.uid})
        return self._algharb_ride_skips()

    # ------------------------------------------------------------------ API of the school office

    @api.model
    def algharb_school_bus_week(self, student_id):
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        return {"week": student._algharb_bus_week(), "skips": student._algharb_ride_skips(),
                "pickup_shift": student.bus_pickup_shift, "dropoff_shift": student.bus_dropoff_shift}

    @api.model
    def algharb_school_bus_shift(self, student_id, pickup_shift=0, dropoff_shift=0):
        """The pupil's own adjustment of their stop's times, in minutes (e.g. +5: always picked up 5 minutes later)."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        values = {}
        for field, raw in (("bus_pickup_shift", pickup_shift), ("bus_dropoff_shift", dropoff_shift)):
            try:
                value = int(raw or 0)
            except (TypeError, ValueError):
                raise UserError(self.env._("The adjustment is a number of minutes, e.g. 5 or -10.")) from None
            if abs(value) > MAX_SHIFT:
                raise UserError(self.env._("The adjustment is %s minutes at most: otherwise choose another stop.",
                                           MAX_SHIFT))
            values[field] = value
        student.write(values)
        return self.algharb_school_bus_week(student.id)

    @api.model
    def algharb_school_ride_skip(self, student_id, date, direction="both", cancel=False):
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        day = _date(self.env, date, self.env._("The date"), True)
        return student._algharb_ride_skip(day, direction, cancel=bool(cancel))

    @api.model
    def algharb_school_ride_skips(self, route_id):
        """The days ahead the pupils of a route will not ride, for its page."""
        self._algharb_check()
        route = self._algharb_get("algharb.school.route", route_id)
        today = self.env["algharb.school.run"]._algharb_today(route.company_id)
        pupils = route.student_ids | route.return_student_ids
        skips = self.env["algharb.school.ride.skip"].search([("student_id", "in", pupils.ids), ("date", ">=", today)])
        return [{"id": s.id, "student_id": s.student_id.id, "name": s.student_id.name, "date": _ds(s.date),
                 "direction": s.direction, "source": s.source} for s in skips]
