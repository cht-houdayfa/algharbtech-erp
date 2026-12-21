"""The school bus on a given day: one-day changes of route or stop (asked by the family, approved by the office with a
seat check), the bus's delay and its arrival time at each stop, the family's door located by the family's phone
(confirmed by the office), and the office's view of today's transport."""
from datetime import datetime, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib import bus_plan, geo
from ..lib.school import format_time
from .school_api import _date, _ds
from .tracking import _iso

DIRECTIONS = ("to_school", "home")
AHEAD_DAYS = 60       # how far ahead a change may be asked
DOOR_ACCURACY_M = 100  # a door's position from a phone less precise than this is refused


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_bus_alert_minutes = fields.Integer(
        string="Bus Alert (min)", default=10,
        help="Families are told when their child's bus is this many minutes from their stop (or 800 m when its "
             "arrival time is not known).")


class AlgharbSchoolRideChange(models.Model):
    """A pupil who takes another route or gets off at another stop on one day, one way (to a grandparent's, a friend's
    birthday): asked by the family until shortly before the trip leaves and approved by the office, or noted by the
    office directly. Approved, it moves the pupil to that trip's list for the day."""
    _name = "algharb.school.ride.change"
    _description = "One-Day Bus Change"
    _order = "date, id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    date = fields.Date(string="Date", required=True, index=True)
    direction = fields.Selection([("to_school", "To School"), ("home", "Home")], string="Trip", required=True)
    route_id = fields.Many2one("algharb.school.route", string="Route", required=True, ondelete="cascade")
    stop_id = fields.Many2one("algharb.school.stop", string="Stop", required=True, ondelete="cascade")
    note = fields.Char(string="Note", help="Who takes the child, the address...")
    state = fields.Selection([("requested", "Requested"), ("approved", "Approved"), ("refused", "Refused"),
                              ("cancelled", "Cancelled")], string="Status", default="requested", required=True,
                             index=True)
    source = fields.Selection([("family", "Family"), ("school", "School")], string="Asked By", required=True,
                              default="school")
    reason = fields.Char(string="Reason for Refusal")
    requested_by_id = fields.Many2one("res.users", string="Asked By", default=lambda self: self.env.user,
                                      ondelete="set null")
    decided_by_id = fields.Many2one("res.users", string="Decided By", ondelete="set null")
    decided_at = fields.Datetime(string="Decided At")

    def _trip(self):
        """The trip of the change's route the pupil takes that day (by weekday and level), or an empty record."""
        self.ensure_one()
        Trip = self.env["algharb.school.trip"]
        route = self.route_id
        if not route.active:
            return Trip
        trips = route._trips(self.direction)
        found = bus_plan.pick_trip([(t.id, t.is_main, t._days(), set(t.level_ids.ids)) for t in trips],
                                   self.date.weekday(), self.student_id.level_id.id)
        return trips.filtered(lambda t: t.id == found)

    @api.model
    def _approved_on(self, day, direction, company):
        return self.sudo().search([("date", "=", day), ("direction", "=", direction), ("state", "=", "approved"),
                                   ("company_id", "=", company.id)])

    def _algharb_row(self):
        self.ensure_one()
        trip = self._trip()
        return {"id": self.id, "student_id": self.student_id.id, "name": self.student_id.name,
                "class_name": self.student_id.class_id.name or "", "date": _ds(self.date), "direction": self.direction,
                "route_id": self.route_id.id, "route": self.route_id.name, "stop_id": self.stop_id.id,
                "stop": self.stop_id.name, "note": self.note or "", "state": self.state, "source": self.source,
                "reason": self.reason or "",
                "time": format_time(t) if trip and (t := trip._stop_time(self.stop_id)) is not None else "",
                "requested_by": self.requested_by_id.name or "", "decided_by": self.decided_by_id.name or ""}

    def _algharb_check_seat(self):
        """The trip of the day has a seat for the pupil (the pupils already on it that day counted)."""
        self.ensure_one()
        trip = self._trip()
        if not trip:
            raise UserError(self.env._("%(route)s has no trip that day.", route=self.route_id.name))
        bus = trip._bus()
        riders = trip._riders_on(self.date)
        if bus and self.student_id not in riders and len(riders) + 1 > bus.seats:
            raise UserError(self.env._("%(bus)s is full that day (%(seats)s seats).", bus=bus.name, seats=bus.seats))
        return trip

    def _algharb_decide(self, approve, reason=None):
        for change in self:
            if change.state != "requested":
                raise UserError(self.env._("This request was already answered."))
            if approve:
                change._algharb_check_seat()
            elif not (reason or "").strip():
                raise UserError(self.env._("Say why the request is refused: the family will read it."))
            change.write({"state": "approved" if approve else "refused", "reason": (reason or "").strip()[:200],
                          "decided_by_id": self.env.uid, "decided_at": fields.Datetime.now()})
        return True


class AlgharbSchoolTripDay(models.Model):
    _inherit = "algharb.school.trip"

    def _riders_on(self, day):
        """The trip's riders on a date, with the day's approved changes: pupils moved to another trip leave its list,
        pupils moved onto it join it (unless no school for their level)."""
        pupils = super()._riders_on(day)
        if day.weekday() not in self._days():
            return pupils
        changes = self.env["algharb.school.ride.change"]._approved_on(day, self.direction, self.company_id)
        if not changes:
            return pupils
        joining = changes.filtered(lambda c: c.student_id.state == "enrolled" and c._trip() == self).student_id
        Calendar = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)
        joining = joining.filtered(lambda s: not Calendar._algharb_closed_on(day, s.level_id))
        return (pupils - changes.student_id) | joining

    def _algharb_day_stop(self, student, day):
        """(stop, time in hours or None) where the pupil gets on (to school) or off (home) on this trip on a day."""
        self.ensure_one()
        change = student._algharb_ride_change(self.direction, day)
        if change and change.route_id == self.route_id:
            return change.stop_id, self._stop_time(change.stop_id)
        stop = student.stop_id if self.direction == "to_school" else student.return_stop_id
        return stop, self._pupil_time(student)


class AlgharbSchoolStopDoor(models.Model):
    """A stop at a family's door can be located by the family from their phone, at their door, once they agreed to
    give the school that place; the office checks it on a map before the bus uses it."""
    _inherit = "algharb.school.stop"

    proposed_latitude = fields.Float(string="Proposed Latitude", digits=(10, 7))
    proposed_longitude = fields.Float(string="Proposed Longitude", digits=(10, 7))
    proposed_accuracy = fields.Float(string="Proposed Accuracy (m)")
    proposed_at = fields.Datetime(string="Proposed At")
    proposed_by_id = fields.Many2one("res.users", string="Proposed By", ondelete="set null")
    location_consent_at = fields.Datetime(
        string="Family's Consent", help="When the family agreed that the school keeps their door's position, only "
                                        "for the bus.")

    def _algharb_proposal(self):
        self.ensure_one()
        if not self.proposed_at:
            return None
        return {"lat": self.proposed_latitude, "lon": self.proposed_longitude, "accuracy": self.proposed_accuracy or None,
                "at": _iso(self.proposed_at), "by": self.proposed_by_id.name or ""}

    def _algharb_propose_location(self, lat, lon, accuracy):
        self.ensure_one()
        fix = geo.position(lat, lon, accuracy)
        if not fix:
            raise UserError(self.env._("The phone gave no position: allow location for this site and try again."))
        if fix[2] is None or fix[2] > DOOR_ACCURACY_M:
            raise UserError(self.env._("The phone's position is not precise enough yet: wait a moment outside your "
                                       "door and try again."))
        now = fields.Datetime.now()
        self.sudo().write({"proposed_latitude": fix[0], "proposed_longitude": fix[1], "proposed_accuracy": fix[2],
                           "proposed_at": now, "proposed_by_id": self.env.uid, "location_consent_at": now})

    def _algharb_clear_proposal(self):
        self.sudo().write({"proposed_latitude": 0, "proposed_longitude": 0, "proposed_accuracy": 0,
                           "proposed_at": False, "proposed_by_id": False})


class AlgharbSchoolRunEta(models.Model):
    """The bus's delay, seen at each stop it passes, and its arrival time at the next ones."""
    _inherit = "algharb.school.run"

    delay_min = fields.Float(string="Delay (min)", help="How late (or early, below 0) the bus was at the last stop it "
                                                        "passed.")
    delay_stop_id = fields.Many2one("algharb.school.stop", string="Last Stop Passed", ondelete="set null")

    def _algharb_minutes(self, at):
        """Minutes since midnight, in the school's time zone, of a UTC datetime."""
        tz = pytz.timezone(self.company_id.partner_id.tz or "Africa/Casablanca")
        local = pytz.utc.localize(at).astimezone(tz)
        return local.hour * 60 + local.minute + local.second / 60.0

    def _algharb_add_points(self, points):
        res = super()._algharb_add_points(points)
        if self.state == "running" and self.position_at:
            self._algharb_update_delay()
        return res

    def _algharb_update_delay(self):
        """At a stop of the trip: how late the bus is there (against the trip's time at that stop)."""
        self.ensure_one()
        here = None
        for stop in self.route_id.stop_ids:
            coords = stop._algharb_coords()
            planned = self.trip_id._stop_time(stop) if coords else None
            if planned is None:
                continue
            distance = geo.distance_m(self.latitude, self.longitude, *coords)
            if distance <= geo.AT_STOP_M and (not here or distance < here[0]):
                here = (distance, stop, planned)
        if here:
            _distance, stop, planned = here
            self.write({"delay_min": round(self._algharb_minutes(self.position_at) - planned * 60, 1),
                        "delay_stop_id": stop.id})

    def _algharb_eta(self, stop, planned=None):
        """Minutes until the running bus reaches a stop (planned: the pupil's time there, in hours), or None when the
        bus's position or a stop it passed do not tell, or the stop is behind it."""
        self.ensure_one()
        if self.state != "running" or not self.position_at or (self._algharb_age() or 0) > geo.STALE_S:
            return None
        order = list(self.route_id.stop_ids.ids)
        calibrated = bool(self.delay_stop_id) and planned is not None
        if calibrated and stop.id in order and self.delay_stop_id.id in order \
                and order.index(stop.id) < order.index(self.delay_stop_id.id):
            return None
        coords = stop._algharb_coords()
        distance = geo.distance_m(self.latitude, self.longitude, *coords) if coords else None
        if distance is None and not calibrated:
            return None
        return bus_plan.eta_minutes(self._algharb_minutes(fields.Datetime.now()),
                                    planned * 60 if planned is not None else None, self.delay_min, calibrated,
                                    distance, self.speed)

    def _algharb_stop_for(self, student):
        """The pupil's stop on this run (the day's change included)."""
        self.ensure_one()
        return self.trip_id._algharb_day_stop(student, self.date)[0]


class AlgharbStudent(models.Model):
    """One-day changes and the door's position (helpers for the office and the parents' area), and the office's view
    of today's transport."""
    _inherit = "algharb.student"

    def _algharb_ride_change(self, direction, day):
        """The pupil's approved change of that day and way, or an empty record."""
        self.ensure_one()
        return self.env["algharb.school.ride.change"].sudo().search([
            ("student_id", "=", self.id), ("date", "=", day), ("direction", "=", direction),
            ("state", "=", "approved")], limit=1)

    def _algharb_ride_on(self, direction, day):
        """(trip, stop, change) the pupil takes on a date one way, a day's approved change included; empty records
        when no bus."""
        self.ensure_one()
        change = self._algharb_ride_change(direction, day)
        if change:
            return change._trip(), change.stop_id, change
        trip = self._algharb_bus_trip(direction, day.weekday())
        stop = self.stop_id if direction == "to_school" else self.return_stop_id
        return trip, (stop if trip else stop.browse()), change

    def _algharb_ride_changes(self, start=None):
        self.ensure_one()
        start = start or fields.Date.context_today(self)
        changes = self.env["algharb.school.ride.change"].sudo().search([
            ("student_id", "=", self.id), ("date", ">=", start), ("state", "in", ("requested", "approved", "refused"))])
        return [c._algharb_row() for c in changes]

    def _algharb_ride_change_ask(self, day, direction, route, stop, note=None, family=False):
        """Asks (family) or notes (office, approved at once) that the pupil takes another route or stop on a day, one
        way or both ("both")."""
        self.ensure_one()
        if direction not in ("both",) + DIRECTIONS:
            raise UserError(self.env._("Choose the trip: morning, afternoon or both."))
        if not route or route.company_id != self.company_id or not route.active:
            raise UserError(self.env._("Choose the route."))
        if not stop or stop.route_id != route:
            raise UserError(self.env._("The stop is not on this route."))
        if stop.family_id and stop.family_id != self.guardian_id:
            raise UserError(self.env._("This stop is another family's door: choose a shared stop."))
        today = self.env["algharb.school.run"]._algharb_today(self.company_id)
        if day < today or day > today + timedelta(days=AHEAD_DAYS):
            raise UserError(self.env._("Choose a day between today and the next two months."))
        closed = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)._algharb_closed_on(
            day, self.level_id)
        if closed:
            raise UserError(self.env._("No school on that day (%s): there is no bus.", closed))
        Change = self.env["algharb.school.ride.change"].sudo()
        minutes = self.company_id.algharb_school_ride_skip_minutes
        tz = self.company_id.partner_id.tz or "Africa/Casablanca"
        created = Change
        for way in DIRECTIONS if direction == "both" else (direction,):
            change = Change.new({"student_id": self.id, "date": day, "direction": way, "route_id": route.id,
                                 "stop_id": stop.id})
            trip = change._trip()
            if not trip:
                raise UserError(self.env._("%(route)s has no trip that day.", route=route.name))
            if family and fields.Datetime.now() > bus_plan.skip_deadline(
                    day, trip.start if trip.end > trip.start else 0, minutes, tz):
                raise UserError(self.env._("It is too late to change this trip online: please call the school (%s).",
                                           self.company_id.phone or ""))
            open_ = Change.search([("student_id", "=", self.id), ("date", "=", day), ("direction", "=", way),
                                   ("state", "in", ("requested", "approved"))])
            if family and open_.filtered(lambda c: c.state == "approved"):
                raise UserError(self.env._("A change is already approved for that day: cancel it first."))
            open_.write({"state": "cancelled"})
            vals = {"student_id": self.id, "date": day, "direction": way, "route_id": route.id, "stop_id": stop.id,
                    "note": (note or "").strip()[:200], "source": "family" if family else "school",
                    "requested_by_id": self.env.uid}
            if not family:
                change = Change.new(vals)
                change._algharb_check_seat()
                vals.update({"state": "approved", "decided_by_id": self.env.uid, "decided_at": fields.Datetime.now()})
            created |= Change.create(vals)
        return created

    def _algharb_ride_change_cancel(self, change_id, family=False):
        self.ensure_one()
        change = self.env["algharb.school.ride.change"].sudo().search([
            ("id", "=", int(change_id or 0)), ("student_id", "=", self.id), ("state", "in", ("requested", "approved"))])
        if not change:
            raise UserError(self.env._("This change no longer exists."))
        if family and change.state == "approved":
            trip = change._trip()
            tz = self.company_id.partner_id.tz or "Africa/Casablanca"
            if trip and fields.Datetime.now() > bus_plan.skip_deadline(
                    change.date, trip.start if trip.end > trip.start else 0,
                    self.company_id.algharb_school_ride_skip_minutes, tz):
                raise UserError(self.env._("It is too late to change this trip online: please call the school (%s).",
                                           self.company_id.phone or ""))
        change.state = "cancelled"
        return True

    @api.model
    def _algharb_route_choices(self, company, guardian=None):
        """The routes and their stops a change may go to: shared stops, and the family's own door."""
        routes = self.env["algharb.school.route"].sudo().search([("company_id", "=", company.id), ("active", "=", True)])
        return [{"id": r.id, "name": r.name, "stops": [
            {"id": s.id, "name": s.name, "home": bool(s.family_id)}
            for s in r.stop_ids if not s.family_id or (guardian and s.family_id == guardian)]} for r in routes]

    # ------------------------------------------------------------------ API of the school office

    @api.model
    def algharb_school_transport_today(self, date=None):
        """A day's transport (today by default): each trip that runs with its riders, seats, the pupils boarded or
        absent, not riding and moved there that day, its run; the changes asked and still to answer, the day's
        changes and 'not riding', and the doors located by families to check."""
        self._algharb_check()
        company = self.env.company
        Run = self.env["algharb.school.run"]
        today = Run._algharb_today(company)
        day = _date(self.env, date, self.env._("The date"), False) or today
        closed = self.env["algharb.school.calendar"].sudo()._algharb_closed_on(day, self.env["algharb.school.level"])
        runs = {r.trip_id.id: r for r in Run.search([("company_id", "=", company.id), ("date", "=", day)])}
        Change = self.env["algharb.school.ride.change"]
        trips = []
        for trip in self.env["algharb.school.trip"].search([("company_id", "=", company.id), ("retired", "=", False)]):
            run = runs.get(trip.id)
            riders = trip._riders_on(day)
            if not run and (not riders or day.weekday() not in trip._days()):
                continue
            bus = (run.bus_id if run else trip._bus())
            marks = {b.student_id.id: b.state for b in run.boarding_ids} if run else {}
            skips = trip._skips_on(day)
            moved = Change._approved_on(day, trip.direction, company).filtered(lambda c, t=trip: c._trip() == t)
            trips.append({
                **self._algharb_trip_row(trip), "riders": len(riders), "seats": bus.seats or 0,
                "bus_name": bus.name or "",
                "boarded": sum(1 for s in riders if marks.get(s.id) in ("boarded", "dropped")),
                "dropped": sum(1 for s in riders if marks.get(s.id) == "dropped"),
                "absent": sum(1 for s in riders if marks.get(s.id) == "absent"),
                "not_riding": sum(1 for s in riders if s.id in skips), "moved_in": len(moved),
                "run_state": run.state if run else "planned", "stalled": bool(run and run.state == "running" and run.stalled),
                "delay": round(run.delay_min) if run and run.state == "running" and run.delay_stop_id else None,
            })
        trips.sort(key=lambda t: (t["start"] or "99", t["route_name"]))
        requests = Change.search([("company_id", "=", company.id), ("state", "=", "requested"), ("date", ">=", today)])
        changes = Change.search([("company_id", "=", company.id), ("date", "=", day), ("state", "=", "approved")])
        skips = self.env["algharb.school.ride.skip"].search([("company_id", "=", company.id), ("date", "=", day)])
        doors = self.env["algharb.school.stop"].search([("company_id", "=", company.id), ("proposed_at", "!=", False)])
        return {"date": _ds(day), "today": _ds(today), "day_off": closed or "", "trips": trips,
                "requests": [c._algharb_row() for c in requests], "changes": [c._algharb_row() for c in changes],
                "skips": [{"id": s.id, "student_id": s.student_id.id, "name": s.student_id.name,
                           "class_name": s.student_id.class_id.name or "", "direction": s.direction, "source": s.source}
                          for s in skips],
                "doors": [{"id": s.id, "name": s.name, "route": s.route_id.name, "route_id": s.route_id.id,
                           "current": {"lat": s.latitude, "lon": s.longitude} if s._algharb_coords() else None,
                           "proposed": s._algharb_proposal()} for s in doors],
                "routes": self._algharb_route_choices(company),
                "pupils": [{"id": s.id, "name": s.name, "class_name": s.class_id.name or ""} for s in self.search(
                    [("company_id", "=", company.id), ("state", "=", "enrolled")], order="name")]}

    @api.model
    def algharb_school_transport_times(self, date=None, route_id=None):
        """A day's times pupil by pupil (today by default, one route or all): for each trip that ran or runs that
        day, each rider's stop and own time, when they got on and got off, and how late (or early) that was against
        their time: picked up (morning) or dropped off (afternoon)."""
        self._algharb_check()
        company = self.env.company
        Run = self.env["algharb.school.run"]
        today = Run._algharb_today(company)
        day = _date(self.env, date, self.env._("The date"), False) or today
        domain = [("company_id", "=", company.id), ("retired", "=", False)]
        if route_id:
            domain.append(("route_id", "=", self._algharb_get("algharb.school.route", route_id).id))
        runs = {r.trip_id.id: r for r in Run.search([("company_id", "=", company.id), ("date", "=", day)])}
        trips = []
        for trip in self.env["algharb.school.trip"].search(domain):
            run = runs.get(trip.id)
            riders = trip._riders_on(day)
            if not run and (not riders or day.weekday() not in trip._days()):
                continue
            marks = {b.student_id.id: b for b in run.boarding_ids} if run else {}
            skips = trip._skips_on(day)
            # A pupil marked on the run but no longer a rider (moved since) still shows what happened.
            pupils = riders | self.browse(list(marks)).exists()
            rows = []
            for student in pupils:
                stop, planned = trip._algharb_day_stop(student, day)
                b = marks.get(student.id)
                on = run._algharb_minutes(b.boarded_at) if b and b.boarded_at else None
                off = run._algharb_minutes(b.dropped_at) if b and b.dropped_at else None
                gap = bus_plan.gap_minutes(planned, on if trip.direction == "to_school" else off)
                rows.append({
                    "id": student.id, "name": student.name, "class_name": student.class_id.name or "",
                    "stop": stop.name or "", "stop_sequence": stop.sequence if stop else 10**6,
                    "time": format_time(planned) if planned is not None else "",
                    "own_time": bool(student.bus_pickup_time if trip.direction == "to_school" else student.bus_dropoff_time),
                    "boarded": format_time(on / 60.0) if on is not None else "",
                    "dropped": format_time(off / 60.0) if off is not None else "",
                    "state": b.state if b else ("skip" if student.id in skips else None),
                    "gap": gap, "late": bus_plan.is_late(gap),
                    "by": (b.dropped_by_id or b.boarded_by_id or b.user_id).name or "" if b else "",
                })
            rows.sort(key=lambda r: (r["time"] or "99", r["stop_sequence"], r["name"]))
            for r in rows:
                r.pop("stop_sequence")
            bus = run.bus_id if run else trip._bus()
            trips.append({**self._algharb_trip_row(trip), "bus_name": bus.name or "",
                          "run_state": run.state if run else "planned",
                          "started": format_time(run._algharb_minutes(run.started_at) / 60.0) if run and run.started_at else "",
                          "ended": format_time(run._algharb_minutes(run.ended_at) / 60.0) if run and run.ended_at else "",
                          "pupils": rows, "late": sum(1 for r in rows if r["late"]),
                          "on_board": sum(1 for r in rows if r["state"] == "boarded")})
        trips.sort(key=lambda t: (t["start"] or "99", t["route_name"]))
        routes = self.env["algharb.school.route"].search([("company_id", "=", company.id)])
        return {"date": _ds(day), "today": _ds(today), "route_id": int(route_id) if route_id else None,
                "late_minutes": bus_plan.LATE_MINUTES, "trips": trips,
                "routes": [{"id": r.id, "name": r.name} for r in routes]}

    @api.model
    def algharb_school_ride_change_decide(self, change_id, approve, reason=None):
        self._algharb_check()
        change = self._algharb_get("algharb.school.ride.change", change_id)
        change._algharb_decide(bool(approve), reason)
        return change._algharb_row()

    @api.model
    def algharb_school_ride_change_save(self, student_id, date, direction, route_id, stop_id, note=None):
        """The office notes a one-day change itself (approved at once, seats checked)."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        route = self._algharb_get("algharb.school.route", route_id)
        stop = route.stop_ids.filtered(lambda s: s.id == int(stop_id or 0))
        day = _date(self.env, date, self.env._("The date"), True)
        return [c._algharb_row() for c in student._algharb_ride_change_ask(day, direction, route, stop, note)]

    @api.model
    def algharb_school_ride_change_cancel(self, change_id):
        self._algharb_check()
        change = self._algharb_get("algharb.school.ride.change", change_id)
        return change.student_id._algharb_ride_change_cancel(change.id)

    @api.model
    def algharb_school_stop_location(self, stop_id, accept):
        """The office accepts the position a family gave for its door (the bus will use it) or refuses it."""
        self._algharb_check()
        stop = self._algharb_get("algharb.school.stop", stop_id)
        if not stop.proposed_at:
            raise UserError(self.env._("No position to check for this stop."))
        if accept:
            stop.write({"latitude": stop.proposed_latitude, "longitude": stop.proposed_longitude})
        stop._algharb_clear_proposal()
        return {"stop_id": stop.id, "lat": stop.latitude or None, "lon": stop.longitude or None}
