import secrets
from datetime import datetime, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib import geo
from ..lib.school import format_time

POINT_EVERY_S = 10     # a position is kept for the trail at most this often ...
POINT_MOVED_M = 30     # ... unless the bus moved this far
KEEP_POINTS_DAYS = 7   # pupils' journeys are not kept longer than a week
MAX_POINTS = 3000      # per run (a position every 10 s for more than 8 hours)


def _iso(value):
    return value.isoformat() + "Z" if value else None


class AlgharbSchoolBus(models.Model):
    _inherit = "algharb.school.bus"

    tracking_token = fields.Char(string="Crew Link Token", copy=False, index=True,
                                 groups="algharb_school_ma.group_school_user",
                                 help="Secret of the link the driver or attendant opens on their phone to share the "
                                      "bus's position. A new link makes the old one stop working.")

    def _algharb_new_token(self):
        for bus in self:
            bus.sudo().tracking_token = secrets.token_urlsafe(24)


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
        self.ensure_one()
        return self.trip_id.route_id._riders(self.direction)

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
               "absent": sum(1 for s in riders if marks.get(s.id) == "absent")}
        if trail:
            points = self.point_ids.sorted("at")[-trail:]
            row["trail"] = [[p.latitude, p.longitude] for p in points]
        return row

    # ------------------------------------------------------------------ the crew's phone (public link, sudo)

    @api.model
    def _algharb_crew_bus(self, token):
        """The bus whose crew link this is; nothing for an unknown or empty token."""
        token = str(token or "")
        if len(token) < 20:
            return self.env["algharb.school.bus"]
        bus = self.env["algharb.school.bus"].sudo().search([("tracking_token", "=", token), ("active", "=", True)], limit=1)
        return bus if bus and secrets.compare_digest(bus.tracking_token or "", token) else self.env["algharb.school.bus"]

    @api.model
    def _algharb_crew_run(self, bus, run_id):
        run = self.sudo().browse(int(run_id or 0)).exists()
        if not run or run.bus_id != bus:
            raise UserError(self.env._("This trip is not this bus's."))
        return run

    @api.model
    def _algharb_bus_trips(self, bus):
        return self.env["algharb.student"].sudo()._algharb_bus_trips(bus)

    @api.model
    def _algharb_crew_info(self, token):
        """What the crew's phone shows: the bus's trips of the day, each with its stops (times and positions), its
        pupils (stop, parent's phone, boarded or not) and its run if started."""
        bus = self._algharb_crew_bus(token)
        if not bus:
            return None
        today = self._algharb_today(bus.company_id)
        runs = {r.trip_id.id: r for r in self.sudo().search([("bus_id", "=", bus.id), ("date", "=", today)])}
        trips = []
        for trip in self._algharb_bus_trips(bus):
            run = runs.get(trip.id)
            marks = {b.student_id.id: b.state for b in run.boarding_ids} if run else {}
            riders = trip.route_id._riders(trip.direction)
            stops = [{"id": s.id, "name": s.name,
                      "time": format_time(s.pickup if trip.direction == "to_school" else s.dropoff)
                      if (s.pickup if trip.direction == "to_school" else s.dropoff) else "",
                      "lat": s.latitude or None, "lon": s.longitude or None} for s in trip.route_id.stop_ids]
            trips.append({
                "id": trip.id, "route_name": trip.route_id.name, "direction": trip.direction,
                "start": format_time(trip.start) if trip.end > trip.start else "",
                "end": format_time(trip.end) if trip.end > trip.start else "",
                "run": run._algharb_row() if run else None, "stops": stops,
                "pupils": [{"id": s.id, "name": s.name, "class_name": s.class_id.name or "",
                            "stop_id": self._algharb_stop_of(s, trip.direction).id or None,
                            "guardian_name": s.guardian_id.name or "", "guardian_phone": s.guardian_id.phone or "",
                            "mark": marks.get(s.id)} for s in riders.sorted("name")],
            })
        return {"school": bus.company_id.name, "date": fields.Date.to_string(today),
                "bus": {"id": bus.id, "name": bus.name, "plate": bus.plate or "", "driver": bus.driver or "",
                        "attendant": bus.attendant or ""},
                "trips": trips}

    @api.model
    def _algharb_crew_start(self, token, trip_id):
        """Starts (or resumes) a trip of the day; a trip the bus left running is finished first."""
        bus = self._algharb_crew_bus(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        trip = self.env["algharb.school.trip"].sudo().browse(int(trip_id or 0)).exists()
        if not trip or not trip.active or trip._bus() != bus:
            raise UserError(self.env._("This trip is not this bus's."))
        today = self._algharb_today(bus.company_id)
        now = fields.Datetime.now()
        self.sudo().search([("bus_id", "=", bus.id), ("state", "=", "running"), ("trip_id", "!=", trip.id)]).write(
            {"state": "done", "ended_at": now})
        run = self.sudo().search([("trip_id", "=", trip.id), ("date", "=", today)], limit=1)
        if run:
            run.write({"state": "running", "ended_at": False, "bus_id": bus.id})
        else:
            run = self.sudo().create({"trip_id": trip.id, "bus_id": bus.id, "date": today, "started_at": now})
        return run._algharb_row()

    @api.model
    def _algharb_crew_ping(self, token, run_id, lat, lon, accuracy=None, speed=None):
        """The bus's position from the crew's phone. Imprecise fixes are ignored; the trail keeps a point every few
        seconds or metres."""
        bus = self._algharb_crew_bus(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        run = self._algharb_crew_run(bus, run_id)
        if run.state != "running":
            return {"ok": False, "state": run.state}
        fix = geo.position(lat, lon, accuracy)
        if not fix:
            return {"ok": False, "state": run.state, "ignored": True}
        lat, lon, accuracy = fix
        now = fields.Datetime.now()
        try:
            kmh = max(0.0, min(float(speed or 0) * 3.6, 200.0))
        except (TypeError, ValueError):
            kmh = 0.0
        last = self.env["algharb.school.run.point"].sudo().search([("run_id", "=", run.id)], order="at desc", limit=1)
        if (not last or (now - last.at).total_seconds() >= POINT_EVERY_S
                or geo.distance_m(last.latitude, last.longitude, lat, lon) >= POINT_MOVED_M):
            if len(run.point_ids) < MAX_POINTS:
                self.env["algharb.school.run.point"].sudo().create({"run_id": run.id, "latitude": lat, "longitude": lon,
                                                                    "at": now})
        run.write({"latitude": lat, "longitude": lon, "accuracy": accuracy or 0.0, "speed": kmh, "position_at": now})
        return {"ok": True, "state": run.state}

    @api.model
    def _algharb_crew_mark(self, token, run_id, student_id, mark):
        """boarded / dropped / absent for a pupil of the trip; no mark clears it."""
        bus = self._algharb_crew_bus(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        run = self._algharb_crew_run(bus, run_id)
        student = run._algharb_riders().filtered(lambda s: s.id == int(student_id or 0))
        if not student:
            raise UserError(self.env._("This pupil is not on this trip."))
        if mark not in ("boarded", "dropped", "absent", None, False, ""):
            raise UserError(self.env._("Unknown mark."))
        Boarding = self.env["algharb.school.boarding"].sudo()
        current = Boarding.search([("run_id", "=", run.id), ("student_id", "=", student.id)], limit=1)
        if not mark:
            current.unlink()
        elif current:
            current.write({"state": mark, "at": fields.Datetime.now()})
        else:
            Boarding.create({"run_id": run.id, "student_id": student.id, "state": mark, "at": fields.Datetime.now()})
        return {"student_id": student.id, "mark": mark or None}

    @api.model
    def _algharb_crew_stop_here(self, token, run_id, stop_id, lat, lon, accuracy=None):
        """Records a stop's position where the bus stands (so parents see how far the bus is from their stop)."""
        bus = self._algharb_crew_bus(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        run = self._algharb_crew_run(bus, run_id)
        stop = run.route_id.stop_ids.filtered(lambda s: s.id == int(stop_id or 0))
        fix = geo.position(lat, lon, accuracy)
        if not stop:
            raise UserError(self.env._("The stop is not on this route."))
        if not fix or (fix[2] or 0) > 100:
            raise UserError(self.env._("The phone's position is not precise enough yet: wait a moment outside."))
        stop.sudo().write({"latitude": fix[0], "longitude": fix[1]})
        return {"stop_id": stop.id, "lat": fix[0], "lon": fix[1]}

    @api.model
    def _algharb_crew_finish(self, token, run_id):
        bus = self._algharb_crew_bus(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        run = self._algharb_crew_run(bus, run_id)
        run.write({"state": "done", "ended_at": fields.Datetime.now()})
        return run._algharb_row()

    # ------------------------------------------------------------------ housekeeping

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
    at = fields.Datetime(required=True)

    _run_student_uniq = models.Constraint("UNIQUE(run_id, student_id)", "One mark per pupil and trip.")


class AlgharbStudent(models.Model):
    """Web frontend API: the crew link of each bus and the map of the buses on the road."""
    _inherit = "algharb.student"

    @api.model
    def algharb_school_bus_link(self, bus_id, renew=False):
        """The secret of the bus's crew link (made on first use); renew makes a new one and the old link stops."""
        self._algharb_check()
        bus = self._algharb_get("algharb.school.bus", bus_id)
        if renew or not bus.sudo().tracking_token:
            bus._algharb_new_token()
        return {"bus_id": bus.id, "token": bus.sudo().tracking_token}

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
