import hashlib
import secrets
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
PAIRING_MINUTES = 15   # life of the QR code that pairs a crew phone
DEVICE_PREFIX = "dv"   # a paired phone's key starts with this, the shareable link's never does
SEEN_EVERY_S = 60      # a phone's "last seen" is written at most this often


def _hash(secret):
    return hashlib.sha256(secret.encode()).hexdigest()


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
    stalled = fields.Boolean(string="No Longer Sending", help="The trip is running but the crew's phone has sent "
                             "nothing for several minutes (screen locked, no signal, battery).")
    device_id = fields.Many2one("algharb.school.bus.device", string="Phone", ondelete="set null")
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
               "absent": sum(1 for s in riders if marks.get(s.id) == "absent"),
               "stalled": self.state == "running" and self.stalled,
               "device": self.device_id.name or ""}
        if trail:
            points = self.point_ids.sorted("at")[-trail:]
            row["trail"] = [[p.latitude, p.longitude] for p in points]
        return row

    # ------------------------------------------------------------------ the crew's phone (public link, sudo)

    @api.model
    def _algharb_crew_bus(self, token):
        """The bus whose crew link (or paired phone's key) this is; nothing for an unknown or empty token."""
        return self._algharb_crew_auth(token)[0]

    @api.model
    def _algharb_crew_auth(self, token):
        """(bus, phone): the phone is set when the key is a paired phone's, which only works while not revoked."""
        token = str(token or "")
        Device = self.env["algharb.school.bus.device"]
        if len(token) < 20:
            return self.env["algharb.school.bus"], Device
        if token.startswith(DEVICE_PREFIX):
            device = Device.sudo().search([("key_hash", "=", _hash(token)), ("state", "=", "paired")], limit=1)
            if not device or not device.bus_id.active:
                return self.env["algharb.school.bus"], Device
            device._algharb_seen()
            return device.bus_id, device
        bus = self.env["algharb.school.bus"].sudo().search([("tracking_token", "=", token), ("active", "=", True)], limit=1)
        if bus and secrets.compare_digest(bus.tracking_token or "", token):
            return bus, Device
        return self.env["algharb.school.bus"], Device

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
        bus, device = self._algharb_crew_auth(token)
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
            run.write({"state": "running", "ended_at": False, "bus_id": bus.id, "stalled": False,
                       "device_id": device.id or run.device_id.id})
        else:
            run = self.sudo().create({"trip_id": trip.id, "bus_id": bus.id, "date": today, "started_at": now,
                                      "device_id": device.id or False})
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
    def _algharb_crew_positions(self, token, run_id, points):
        """Positions a paired phone kept and sends in one go (it records them even with no signal): each has a
        sequence number, so a batch sent twice is only counted once, and the time it was taken."""
        bus, device = self._algharb_crew_auth(token)
        if not bus:
            raise UserError(self.env._("This link no longer works: ask the school for the new one."))
        run = self._algharb_crew_run(bus, run_id)
        if not isinstance(points, list) or len(points) > MAX_BATCH:
            raise UserError(self.env._("Too many positions at once."))
        now = fields.Datetime.now()
        start = (run.started_at or now) - timedelta(minutes=2)
        end = (run.ended_at if run.state == "done" and run.ended_at else now) + timedelta(minutes=2)
        last_seq = device.last_seq if device else 0
        kept, top = [], last_seq
        for p in points:
            if not isinstance(p, dict):
                continue
            try:
                seq = float(p.get("seq") or 0)
                at = datetime.fromtimestamp(float(p.get("at")), timezone.utc).replace(tzinfo=None)
            except (TypeError, ValueError, OverflowError, OSError):
                continue
            if device and seq <= last_seq:
                continue  # already received
            top = max(top, seq)
            fix = geo.position(p.get("lat"), p.get("lon"), p.get("accuracy"))
            if fix and start <= at <= end:
                kept.append((min(at, now), fix, _kmh(p.get("speed"))))
        if device and top > last_seq:
            device.sudo().last_seq = top
        if kept:
            run._algharb_add_points(kept)
        return {"ok": True, "state": run.state, "accepted": len(kept), "last_seq": int(top)}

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

    @api.model
    def _algharb_crew_pair(self, code, name="", platform=""):
        """Trades the QR code shown in the office (single use, a few minutes) for the phone's own key, which the
        office can revoke. Returns the key once: only its fingerprint is stored."""
        code = str(code or "")
        Device = self.env["algharb.school.bus.device"].sudo()
        device = Device.search([("pairing_hash", "=", _hash(code)), ("state", "=", "pending")], limit=1) if len(code) >= 20 else Device
        if not device or not device.pairing_expires or device.pairing_expires < fields.Datetime.now() or not device.bus_id.active:
            raise UserError(self.env._("This code has expired: show a new one from the school's transport page."))
        key = DEVICE_PREFIX + secrets.token_urlsafe(32)
        device.write({"state": "paired", "key_hash": _hash(key), "pairing_hash": False, "pairing_expires": False,
                      "name": (str(name or "").strip()[:60] or device.name), "platform": str(platform or "")[:30],
                      "paired_at": fields.Datetime.now(), "last_seen": fields.Datetime.now()})
        bus = device.bus_id
        return {"key": key, "device_id": device.id, "school": bus.company_id.name,
                "bus": {"id": bus.id, "name": bus.name, "plate": bus.plate or ""}}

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


class AlgharbSchoolBusDevice(models.Model):
    """A driver's or attendant's phone paired with a bus by scanning a QR code shown in the office: the crew app
    then sends the bus's position with the phone's own key, which the office can revoke at any time."""
    _name = "algharb.school.bus.device"
    _description = "School Bus Crew Phone"
    _order = "bus_id, id desc"

    name = fields.Char(string="Phone", required=True, default=lambda self: self.env._("Crew phone"))
    bus_id = fields.Many2one("algharb.school.bus", string="Bus", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="bus_id.company_id", store=True, index=True)
    state = fields.Selection([("pending", "Waiting for the Phone"), ("paired", "Paired"), ("revoked", "Revoked")],
                             string="Status", default="pending", required=True, index=True)
    platform = fields.Char(string="System")
    pairing_hash = fields.Char(groups="base.group_system", copy=False, index=True)
    pairing_expires = fields.Datetime(string="Code Valid Until", copy=False)
    key_hash = fields.Char(groups="base.group_system", copy=False, index=True)
    # The phone numbers its positions in increasing order (the time they were taken, in ms, does): a batch sent again
    # after a lost reply is only counted once.
    last_seq = fields.Float(groups="base.group_system", copy=False, digits=(16, 0))
    paired_at = fields.Datetime(string="Paired At", copy=False)
    last_seen = fields.Datetime(string="Last Seen", copy=False)
    revoked_at = fields.Datetime(string="Revoked At", copy=False)

    def _algharb_seen(self):
        now = fields.Datetime.now()
        for device in self.sudo():
            if not device.last_seen or (now - device.last_seen).total_seconds() >= SEEN_EVERY_S:
                device.last_seen = now

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "bus_id": self.bus_id.id, "name": self.name, "platform": self.platform or "",
                "state": self.state, "paired_at": _iso(self.paired_at), "last_seen": _iso(self.last_seen),
                "expires": _iso(self.pairing_expires) if self.state == "pending" else None}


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

    @api.model
    def algharb_school_bus_pair(self, bus_id):
        """A single-use code (shown as a QR code) that pairs a crew phone with the bus for a few minutes; the codes
        not used before are dropped."""
        self._algharb_check()
        bus = self._algharb_get("algharb.school.bus", bus_id)
        Device = self.env["algharb.school.bus.device"].sudo()
        Device.search([("bus_id", "=", bus.id), ("state", "=", "pending")]).unlink()
        code = secrets.token_urlsafe(18)
        device = Device.create({"bus_id": bus.id, "pairing_hash": _hash(code),
                                "pairing_expires": fields.Datetime.now() + timedelta(minutes=PAIRING_MINUTES)})
        return {"bus_id": bus.id, "device_id": device.id, "code": code, "expires": _iso(device.pairing_expires),
                "minutes": PAIRING_MINUTES}

    @api.model
    def algharb_school_bus_devices(self):
        """The phones paired with the school's buses (revoked ones of the last month too)."""
        self._algharb_check()
        devices = self.env["algharb.school.bus.device"].search([
            ("company_id", "=", self.env.company.id), "|", ("state", "=", "paired"),
            "&", ("state", "=", "revoked"), ("revoked_at", ">=", fields.Datetime.now() - timedelta(days=30))])
        return [d._algharb_row() for d in devices]

    @api.model
    def algharb_school_bus_device_revoke(self, device_id):
        """The phone can no longer send positions or tick pupils; a new QR code is needed to pair it again."""
        self._algharb_check()
        device = self._algharb_get("algharb.school.bus.device", device_id)
        device.sudo().write({"state": "revoked", "key_hash": False, "revoked_at": fields.Datetime.now()})
        return device._algharb_row()
