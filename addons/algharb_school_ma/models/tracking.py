from datetime import datetime, timedelta, timezone

import pytz

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib import geo
from ..lib.school import format_time

POINT_EVERY_S = 10     # a position is kept for the trail at most this often ...
POINT_MOVED_M = 30     # ... unless the bus moved this far
KEEP_POINTS_DAYS = 7   # pupils' journeys are not kept longer than a week
MAX_POINTS = 3000      # per run (a position every 10 s for more than 8 hours)
MAX_BATCH = 200        # positions a phone may send at once (it keeps them while offline)
STALL_S = 300          # a running trip silent this long is reported to the school


def _iso(value):
    return value.isoformat() + "Z" if value else None


class AlgharbSchoolStop(models.Model):
    _inherit = "algharb.school.stop"

    latitude = fields.Float(string="Latitude", digits=(10, 7))
    longitude = fields.Float(string="Longitude", digits=(10, 7))

    def _algharb_coords(self):
        self.ensure_one()
        return (self.latitude, self.longitude) if self.latitude or self.longitude else None


class AlgharbSchoolRun(models.Model):
    """A trip made on a day: started from the crew's phone, which then sends the bus's position until the trip is
    over, and on which the crew ticks the pupils who board, are dropped off or are absent."""
    _name = "algharb.school.run"
    _description = "School Bus Run"
    _order = "date desc, started_at desc, id desc"

    trip_id = fields.Many2one("algharb.school.trip", string="Trip", required=True, ondelete="cascade", index=True)
    route_id = fields.Many2one(related="trip_id.route_id", store=True)
    direction = fields.Selection(related="trip_id.direction", store=True)
    company_id = fields.Many2one(related="trip_id.company_id", store=True, index=True)
    bus_id = fields.Many2one("algharb.school.bus", string="Bus", required=True, ondelete="cascade", index=True)
    date = fields.Date(string="Date", required=True, index=True)
    state = fields.Selection([("running", "Running"), ("done", "Done")], string="Status", default="running",
                             required=True, index=True)
    started_at = fields.Datetime(string="Started At")
    ended_at = fields.Datetime(string="Ended At")
    latitude = fields.Float(string="Latitude", digits=(10, 7))
    longitude = fields.Float(string="Longitude", digits=(10, 7))
    accuracy = fields.Float(string="Accuracy (m)")
    speed = fields.Float(string="Speed (km/h)")
    position_at = fields.Datetime(string="Position At")
    stalled = fields.Boolean(string="No Longer Sending", help="The trip is running but the crew's phone has sent "
                             "nothing for several minutes (screen locked, no signal, battery).")
    started_by_id = fields.Many2one("res.users", string="Started By", ondelete="set null")
    ended_by_id = fields.Many2one("res.users", string="Ended By", ondelete="set null")
    # Positions carry an increasing number (the time the phone took them, in ms): a batch sent again after a lost
    # reply is only counted once.
    last_seq = fields.Float(string="Last Position Number", digits=(16, 0), copy=False)
    point_ids = fields.One2many("algharb.school.run.point", "run_id", string="Positions")
    boarding_ids = fields.One2many("algharb.school.boarding", "run_id", string="Boarding")

    _trip_day_uniq = models.Constraint("UNIQUE(trip_id, date)", "A trip runs once a day.")

    @api.model
    def _algharb_today(self, company):
        tz = pytz.timezone(company.partner_id.tz or "Africa/Casablanca")
        return datetime.now(pytz.utc).astimezone(tz).date()

    def _algharb_age(self):
        self.ensure_one()
        return int((fields.Datetime.now() - self.position_at).total_seconds()) if self.position_at else None

    def _algharb_riders(self):
        """The pupils of the trip on the run's day (those whose trip that weekday it is, school open for them)."""
        self.ensure_one()
        return self.trip_id._riders_on(self.date)

    @staticmethod
    def _algharb_stop_of(student, direction):
        return student.stop_id if direction == "to_school" else student.return_stop_id

    def _algharb_position(self):
        """The bus's last position, its age, and whether it is too old to trust."""
        self.ensure_one()
        if not self.position_at:
            return None
        age = self._algharb_age()
        return {"lat": self.latitude, "lon": self.longitude, "accuracy": self.accuracy or None, "speed": self.speed,
                "at": _iso(self.position_at), "age": age, "stale": self.state == "running" and age > geo.STALE_S}

    def _algharb_row(self, trail=0):
        self.ensure_one()
        riders = self._algharb_riders()
        marks = {b.student_id.id: b.state for b in self.boarding_ids}
        row = {"id": self.id, "trip_id": self.trip_id.id, "route_id": self.route_id.id, "route_name": self.route_id.name,
               "direction": self.direction, "bus_id": self.bus_id.id, "bus_name": self.bus_id.name,
               "driver": self.bus_id.driver or "", "driver_phone": self.bus_id.driver_phone or "",
               "date": fields.Date.to_string(self.date), "state": self.state, "started_at": _iso(self.started_at),
               "ended_at": _iso(self.ended_at), "position": self._algharb_position(), "riders": len(riders),
               "boarded": sum(1 for s in riders if marks.get(s.id) in ("boarded", "dropped")),
               "absent": sum(1 for s in riders if marks.get(s.id) == "absent"),
               "stalled": self.state == "running" and self.stalled,
               "started_by": self.started_by_id.name or "", "ended_by": self.ended_by_id.name or ""}
        if trail:
            points = self.point_ids.sorted("at")[-trail:]
            row["trail"] = [[p.latitude, p.longitude] for p in points]
        return row

    # ------------------------------------------------------------------ the crew's phone (crew accounts, see crew.py)
    # `bus` is the bus of the signed-in crew member, already checked by algharb.school.crew.app; sudo below.

    @api.model
    def _algharb_crew_run(self, buses, run_id):
        run = self.sudo().browse(int(run_id or 0)).exists()
        if not run or run.bus_id not in buses:
            raise UserError(self.env._("This trip is not this bus's."))
        return run

    @api.model
    def _algharb_bus_trips(self, bus):
        return self.env["algharb.student"].sudo()._algharb_bus_trips(bus)

    @api.model
    def _algharb_crew_info(self, bus):
        """What the crew's phone shows: the bus's trips of the day (those running on this weekday with pupils, none on
        a day without school), each with its stops (times and positions), its pupils (stop, time, parent's phone,
        boarded or not, not riding today) and its run if started."""
        today = self._algharb_today(bus.company_id)
        runs = {r.trip_id.id: r for r in self.sudo().search([("bus_id", "=", bus.id), ("date", "=", today)])}
        day_off = self.env["algharb.school.calendar"].sudo().with_company(bus.company_id)._algharb_closed_on(
            today, self.env["algharb.school.level"])
        trips = []
        for trip in self._algharb_bus_trips(bus):
            run = runs.get(trip.id)
            riders = trip._riders_on(today)
            if not run and (day_off or not riders):
                continue
            marks = {b.student_id.id: b for b in run.boarding_ids} if run else {}
            skips = trip._skips_on(today)
            stops = [{"id": s.id, "name": s.name,
                      "time": format_time(t) if (t := trip._stop_time(s)) is not None else "",
                      "lat": s.latitude or None, "lon": s.longitude or None} for s in trip.route_id.stop_ids]
            trips.append({
                "id": trip.id, "route_name": trip.route_id.name, "direction": trip.direction,
                "start": format_time(trip.start) if trip.end > trip.start else "",
                "end": format_time(trip.end) if trip.end > trip.start else "",
                "run": run._algharb_row() if run else None, "stops": stops,
                "pupils": [self._algharb_crew_pupil(trip, s, today, skips, marks) for s in riders.sorted("name")],
            })
        return {"school": bus.company_id.name, "date": fields.Date.to_string(today), "day_off": day_off or "",
                "bus": {"id": bus.id, "name": bus.name, "plate": bus.plate or "", "driver": bus.driver or "",
                        "attendant": bus.attendant or ""},
                "trips": trips}

    @api.model
    def _algharb_crew_pupil(self, trip, student, day, skips, marks):
        stop, time = trip._algharb_day_stop(student, day)
        change = student._algharb_ride_change(trip.direction, day)
        health = student._algharb_health_record()
        shared = health if health and health.share_alerts else None
        return {"id": student.id, "name": student.name, "class_name": student.class_id.name or "",
                "stop_id": stop.id or None, "guardian_name": student.guardian_id.name or "",
                "guardian_phone": student.guardian_id.phone or "",
                "time": format_time(time) if time is not None else "", "skip": skips.get(student.id) or None,
                "changed": bool(change), "note": change.note or "" if change else "",
                "mark": marks[student.id].state if student.id in marks else None,
                "boarded_at": _iso(marks[student.id].boarded_at) if student.id in marks else None,
                "dropped_at": _iso(marks[student.id].dropped_at) if student.id in marks else None,
                # What the family agreed the crew should know, and who to call in an emergency.
                "health": shared._alerts() if shared else [], "severe": shared._severe() if shared else False,
                "emergency_phone": (shared.contact1_phone or "") if shared else ""}

    @api.model
    def _algharb_crew_start(self, bus, trip_id):
        """Starts (or resumes) a trip of the day; a trip the bus left running is finished first."""
        trip = self.env["algharb.school.trip"].sudo().browse(int(trip_id or 0)).exists()
        if not trip or not trip.active or trip.retired or trip._bus() != bus:
            raise UserError(self.env._("This trip is not this bus's."))
        today = self._algharb_today(bus.company_id)
        now = fields.Datetime.now()
        self.sudo().search([("bus_id", "=", bus.id), ("state", "=", "running"), ("trip_id", "!=", trip.id)]).write(
            {"state": "done", "ended_at": now, "ended_by_id": self.env.uid})
        run = self.sudo().search([("trip_id", "=", trip.id), ("date", "=", today)], limit=1)
        if run:
            run.write({"state": "running", "ended_at": False, "ended_by_id": False, "bus_id": bus.id, "stalled": False})
        else:
            run = self.sudo().create({"trip_id": trip.id, "bus_id": bus.id, "date": today, "started_at": now,
                                      "started_by_id": self.env.uid})
        return run._algharb_row()

    @api.model
    def _algharb_crew_ping(self, buses, run_id, lat, lon, accuracy=None, speed=None):
        """The bus's position from the crew's phone. Imprecise fixes are ignored; the trail keeps a point every few
        seconds or metres."""
        run = self._algharb_crew_run(buses, run_id)
        if run.state != "running":
            return {"ok": False, "state": run.state}
        fix = geo.position(lat, lon, accuracy)
        if not fix:
            return {"ok": False, "state": run.state, "ignored": True}
        run._algharb_add_points([(fields.Datetime.now(), fix, _kmh(speed))])
        return {"ok": True, "state": run.state}

    def _algharb_add_points(self, points):
        """Adds positions [(at, (lat, lon, accuracy), km/h)] sorted by time: the trail keeps a point every few seconds
        or metres, the bus's position is the newest one."""
        self.ensure_one()
        Point = self.env["algharb.school.run.point"].sudo()
        last = Point.search([("run_id", "=", self.id)], order="at desc", limit=1)
        last = (last.at, last.latitude, last.longitude) if last else None
        count = Point.search_count([("run_id", "=", self.id)])
        new = []
        for at, (lat, lon, accuracy), kmh in sorted(points, key=lambda p: p[0]):
            if (not last or abs((at - last[0]).total_seconds()) >= POINT_EVERY_S
                    or geo.distance_m(last[1], last[2], lat, lon) >= POINT_MOVED_M):
                if count + len(new) < MAX_POINTS:
                    new.append({"run_id": self.id, "latitude": lat, "longitude": lon, "at": at})
                    last = (at, lat, lon)
        if new:
            Point.create(new)
        at, (lat, lon, accuracy), kmh = max(points, key=lambda p: p[0])
        if self.state == "running" and (not self.position_at or at >= self.position_at):
            self.write({"latitude": lat, "longitude": lon, "accuracy": accuracy or 0.0, "speed": kmh,
                        "position_at": at, "stalled": False})

    @api.model
    def _algharb_crew_positions(self, buses, run_id, points):
        """Positions the crew's phone kept and sends in one go (it records them even with no signal): each has an
        increasing number, so a batch sent twice is only counted once, and the time it was taken."""
        run = self._algharb_crew_run(buses, run_id)
        if not isinstance(points, list) or len(points) > MAX_BATCH:
            raise UserError(self.env._("Too many positions at once."))
        now = fields.Datetime.now()
        start = (run.started_at or now) - timedelta(minutes=2)
        end = (run.ended_at if run.state == "done" and run.ended_at else now) + timedelta(minutes=2)
        last_seq = run.last_seq
        kept, top = [], last_seq
        for p in points:
            if not isinstance(p, dict):
                continue
            try:
                seq = float(p.get("seq") or 0)
                at = datetime.fromtimestamp(float(p.get("at")), timezone.utc).replace(tzinfo=None)
            except (TypeError, ValueError, OverflowError, OSError):
                continue
            if seq <= last_seq:
                continue  # already received
            top = max(top, seq)
            fix = geo.position(p.get("lat"), p.get("lon"), p.get("accuracy"))
            if fix and start <= at <= end:
                kept.append((min(at, now), fix, _kmh(p.get("speed"))))
        if top > last_seq:
            run.last_seq = top
        if kept:
            run._algharb_add_points(kept)
        return {"ok": True, "state": run.state, "accepted": len(kept), "last_seq": int(top)}

    def _algharb_mark_time(self, at=None):
        """When a mark was taken: the time the phone says (it keeps marks made with no network and sends them later),
        within the trip (from a little before it started) and never in the future; now when it says nothing."""
        self.ensure_one()
        now = fields.Datetime.now()
        try:
            when = datetime.fromtimestamp(float(at), timezone.utc).replace(tzinfo=None) if at else None
        except (TypeError, ValueError, OverflowError, OSError):
            when = None
        earliest = (self.started_at or self.create_date or now) - timedelta(minutes=2)
        if when is None or when > now + timedelta(minutes=1) or when < earliest:
            return now
        return min(when, now)

    @api.model
    def _algharb_crew_mark(self, buses, run_id, student_id, mark, at=None):
        """boarded / dropped / absent for a pupil of the trip; no mark clears it. The times the pupil got on and got
        off are kept apart: dropping a pupil off keeps the time they boarded, boarding again after a drop-off
        (a mistaken tap) only takes the drop-off back."""
        run = self._algharb_crew_run(buses, run_id)
        student = run._algharb_riders().filtered(lambda s: s.id == int(student_id or 0))
        if not student:
            raise UserError(self.env._("This pupil is not on this trip."))
        if mark not in ("boarded", "dropped", "absent", None, False, ""):
            raise UserError(self.env._("Unknown mark."))
        run._algharb_set_mark(student, mark or None, run._algharb_mark_time(at))
        return {"student_id": student.id, "mark": mark or None, **run._algharb_mark_times(student)}

    @api.model
    def _algharb_crew_drop_all(self, buses, run_id, at=None):
        """Every pupil still on the bus gets off (arrival at school): one tap for the whole bus."""
        run = self._algharb_crew_run(buses, run_id)
        when = run._algharb_mark_time(at)
        on_board = run.boarding_ids.filtered(lambda b: b.state == "boarded").student_id & run._algharb_riders()
        for student in on_board:
            run._algharb_set_mark(student, "dropped", when)
        return {"dropped": on_board.ids, "at": _iso(when)}

    def _algharb_set_mark(self, student, mark, when):
        self.ensure_one()
        Boarding = self.env["algharb.school.boarding"].sudo()
        current = Boarding.search([("run_id", "=", self.id), ("student_id", "=", student.id)], limit=1)
        if not mark:
            current.unlink()
            return current
        values = {"state": mark, "at": when, "user_id": self.env.uid}
        if mark == "absent":
            values.update(boarded_at=False, dropped_at=False, boarded_by_id=False, dropped_by_id=False)
        elif mark == "boarded":
            if current.state == "dropped" and current.boarded_at:
                values.update(dropped_at=False, dropped_by_id=False, at=current.boarded_at)
            elif current.state != "boarded" or not current.boarded_at:
                values.update(boarded_at=when, boarded_by_id=self.env.uid, dropped_at=False, dropped_by_id=False)
            else:
                values["at"] = current.boarded_at  # sent twice: the first time stays
        elif mark == "dropped":
            if current.state == "dropped" and current.dropped_at:
                values["at"] = current.dropped_at
            else:
                values.update(dropped_at=when, dropped_by_id=self.env.uid)
        if current:
            current.write(values)
            return current
        return Boarding.create({"run_id": self.id, "student_id": student.id, **values})

    def _algharb_mark_times(self, student):
        """The times (ISO, UTC) a pupil got on and off on this run."""
        self.ensure_one()
        b = self.boarding_ids.filtered(lambda x: x.student_id == student)[:1]
        return {"boarded_at": _iso(b.boarded_at) if b else None, "dropped_at": _iso(b.dropped_at) if b else None}

    @api.model
    def _algharb_crew_stop_here(self, buses, run_id, stop_id, lat, lon, accuracy=None):
        """Records a stop's position where the bus stands (so parents see how far the bus is from their stop)."""
        run = self._algharb_crew_run(buses, run_id)
        stop = run.route_id.stop_ids.filtered(lambda s: s.id == int(stop_id or 0))
        fix = geo.position(lat, lon, accuracy)
        if not stop:
            raise UserError(self.env._("The stop is not on this route."))
        if not fix or (fix[2] or 0) > 100:
            raise UserError(self.env._("The phone's position is not precise enough yet: wait a moment outside."))
        stop.sudo().write({"latitude": fix[0], "longitude": fix[1]})
        return {"stop_id": stop.id, "lat": fix[0], "lon": fix[1]}

    @api.model
    def _algharb_crew_finish(self, buses, run_id):
        run = self._algharb_crew_run(buses, run_id)
        run.write({"state": "done", "ended_at": fields.Datetime.now(), "ended_by_id": self.env.uid})
        return run._algharb_row()

    # ------------------------------------------------------------------ housekeeping

    @api.model
    def _algharb_cron_stalled(self):
        """Running trips whose phone went silent are flagged for the school's live map (and back when it sends)."""
        limit = fields.Datetime.now() - timedelta(seconds=STALL_S)
        runs = self.sudo().search([("state", "=", "running"), ("stalled", "=", False)])
        runs.filtered(lambda r: (r.position_at or r.started_at or r.create_date) < limit).write({"stalled": True})

    @api.model
    def _algharb_cron_tracking(self):
        """Finishes the trips left running on an earlier day and forgets positions older than a week."""
        for company in self.env["res.company"].sudo().search([]):
            today = self._algharb_today(company)
            self.sudo().search([("company_id", "=", company.id), ("state", "=", "running"), ("date", "<", today)]).write(
                {"state": "done", "ended_at": fields.Datetime.now()})
        limit = fields.Datetime.now() - timedelta(days=KEEP_POINTS_DAYS)
        self.env["algharb.school.run.point"].sudo().search([("at", "<", limit)]).unlink()
        self.sudo().search([("date", "<", limit.date())]).write({"latitude": 0, "longitude": 0, "position_at": False})


def _kmh(speed):
    """Speed from the phone in m/s, as km/h (0 when unknown, capped)."""
    try:
        return max(0.0, min(float(speed or 0) * 3.6, 200.0))
    except (TypeError, ValueError):
        return 0.0


class AlgharbSchoolRunPoint(models.Model):
    _name = "algharb.school.run.point"
    _description = "School Bus Position"
    _order = "at"

    run_id = fields.Many2one("algharb.school.run", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="run_id.company_id", store=True, index=True)
    latitude = fields.Float(digits=(10, 7), required=True)
    longitude = fields.Float(digits=(10, 7), required=True)
    at = fields.Datetime(required=True, index=True)


class AlgharbSchoolBoarding(models.Model):
    _name = "algharb.school.boarding"
    _description = "School Bus Boarding"
    _order = "at"

    run_id = fields.Many2one("algharb.school.run", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="run_id.company_id", store=True, index=True)
    student_id = fields.Many2one("algharb.student", required=True, ondelete="cascade", index=True)
    state = fields.Selection([("boarded", "Boarded"), ("dropped", "Dropped Off"), ("absent", "Absent")],
                             required=True)
    at = fields.Datetime(required=True, help="When the pupil's status last changed.")
    user_id = fields.Many2one("res.users", string="Marked By", ondelete="set null")
    boarded_at = fields.Datetime(string="Got On At")
    dropped_at = fields.Datetime(string="Got Off At")
    boarded_by_id = fields.Many2one("res.users", string="Boarding Marked By", ondelete="set null")
    dropped_by_id = fields.Many2one("res.users", string="Drop-off Marked By", ondelete="set null")

    _run_student_uniq = models.Constraint("UNIQUE(run_id, student_id)", "One mark per pupil and trip.")


class AlgharbStudent(models.Model):
    """Web frontend API: the map of the buses on the road."""
    _inherit = "algharb.student"

    @api.model
    def algharb_school_live(self):
        """Today's runs with the buses' positions and trails, and the stops of their routes, for the office's map."""
        self._algharb_check()
        company = self.env.company
        Run = self.env["algharb.school.run"]
        runs = Run.search([("company_id", "=", company.id), ("date", "=", Run._algharb_today(company))])
        stops = runs.route_id.stop_ids.filtered(lambda s: s.latitude or s.longitude)
        return {"date": fields.Date.to_string(Run._algharb_today(company)),
                "runs": [r._algharb_row(trail=120) for r in runs.sorted(lambda r: (r.state != "running", r.started_at or r.create_date))],
                "stops": [{"id": s.id, "name": s.name, "route_id": s.route_id.id, "lat": s.latitude, "lon": s.longitude}
                          for s in stops]}
