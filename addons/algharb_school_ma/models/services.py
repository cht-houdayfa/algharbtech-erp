from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib import bus_plan


class AlgharbSchoolBus(models.Model):
    _name = "algharb.school.bus"
    _description = "School Bus"
    _order = "name, id"

    name = fields.Char(string="Bus", required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    plate = fields.Char(string="Plate Number")
    seats = fields.Integer(string="Seats", default=30)
    driver = fields.Char(string="Driver")
    driver_phone = fields.Char(string="Driver's Phone")
    attendant = fields.Char(string="Attendant")
    active = fields.Boolean(default=True)
    route_ids = fields.One2many("algharb.school.route", "bus_id", string="Routes")

    @api.constrains("seats")
    def _check_seats(self):
        for bus in self:
            if bus.seats < 1:
                raise ValidationError(self.env._("A bus has at least one seat."))


class AlgharbSchoolRoute(models.Model):
    """A bus round: its stops in order, with the morning pick-up and afternoon drop-off times. Its monthly fee
    replaces the school's transport fee when set (farther areas cost more)."""
    _name = "algharb.school.route"
    _description = "School Transport Route"
    _order = "name, id"

    name = fields.Char(string="Route", required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    bus_id = fields.Many2one("algharb.school.bus", string="Bus", ondelete="restrict", index=True)
    fee = fields.Monetary(string="Monthly Fee", currency_field="currency_id",
                          help="Leave empty to bill the school's transport fee.")
    stop_ids = fields.One2many("algharb.school.stop", "route_id", string="Stops")
    trip_ids = fields.One2many("algharb.school.trip", "route_id", string="Trips")
    student_ids = fields.One2many("algharb.student", "route_id", string="Morning Pupils")
    return_student_ids = fields.One2many("algharb.student", "return_route_id", string="Afternoon Pupils")
    active = fields.Boolean(default=True)

    _name_uniq = models.Constraint("UNIQUE(company_id, name)", "This route already exists.")

    @api.constrains("bus_id", "company_id", "active")
    def _check_bus(self):
        for route in self:
            if route.bus_id and route.bus_id.company_id != route.company_id:
                raise ValidationError(self.env._("The bus belongs to another school."))
        self.trip_ids._check_clash()

    @api.model_create_multi
    def create(self, vals_list):
        routes = super().create(vals_list)
        for route in routes:
            missing = {"to_school", "home"} - set(route.trip_ids.filtered("is_main").mapped("direction"))
            if missing:
                self.env["algharb.school.trip"].create([{"route_id": route.id, "direction": d, "is_main": True}
                                                        for d in sorted(missing)])
        return routes

    def _riders(self, direction):
        """The enrolled pupils of the route in this direction (whichever of its trips they take on a day)."""
        self.ensure_one()
        pupils = self.student_ids if direction == "to_school" else self.return_student_ids
        return pupils.filtered(lambda s: s.state == "enrolled")

    def _trips(self, direction):
        """The route's trips this way still in use: the main one first, then the special ones."""
        self.ensure_one()
        return self.trip_ids.filtered(lambda t: t.direction == direction and not t.retired).sorted(
            lambda t: (not t.is_main, t.start, t.id))

    def _main_trip(self, direction):
        self.ensure_one()
        return self._trips(direction).filtered("is_main")[:1]

    def _default_times(self, direction):
        """A trip window from the stops' times: the morning trip from the first pick-up to a quarter of an hour after
        the last one (the ride to school), the afternoon trip from a quarter of an hour before the first drop-off."""
        self.ensure_one()
        times = [s.pickup if direction == "to_school" else s.dropoff for s in self.stop_ids]
        times = [t for t in times if t]
        if not times:
            return 0.0, 0.0
        if direction == "to_school":
            return min(times), min(max(times) + 0.25, 23.99)
        return max(min(times) - 0.25, 0.0), max(times)


class AlgharbSchoolTrip(models.Model):
    """One run of a route: to school or home. Each route has a main trip each way, on the school days it runs; special
    trips take over on some weekdays (Wednesday's half day) or for some levels (the middle school leaving later). A
    special trip passes the same stops, as much earlier or later as it leaves. Each trip has its own bus (the route's
    by default) and time window, so one bus can make several trips a day as long as they do not overlap."""
    _name = "algharb.school.trip"
    _description = "School Bus Trip"
    _order = "start, route_id, direction"

    route_id = fields.Many2one("algharb.school.route", string="Route", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="route_id.company_id", store=True, index=True)
    active = fields.Boolean(related="route_id.active", store=True)
    direction = fields.Selection([("to_school", "To School"), ("home", "Home")], string="Direction", required=True)
    bus_id = fields.Many2one("algharb.school.bus", string="Bus", ondelete="restrict", index=True,
                             help="Leave empty to use the route's bus.")
    start = fields.Float(string="Departure")
    end = fields.Float(string="Arrival")
    is_main = fields.Boolean(string="Main Trip", help="The route's everyday trip this way; the others are special "
                                                      "trips for some weekdays or levels.")
    weekdays = fields.Char(string="Weekdays", default=bus_plan.SCHOOL_DAYS, required=True,
                           help="The days the trip runs: 0 Monday ... 5 Saturday.")
    level_ids = fields.Many2many("algharb.school.level", string="Levels",
                                 help="A special trip only for these levels. Empty: every level.")
    retired = fields.Boolean(string="No Longer Used", help="A special trip removed after it ran: kept for its history.")

    @api.depends("route_id.name", "direction", "is_main", "weekdays", "level_ids")
    def _compute_display_name(self):
        labels = dict(self._fields["direction"]._description_selection(self.env))
        for trip in self:
            name = "%s (%s)" % (trip.route_id.name or "", labels.get(trip.direction, ""))
            if not trip.is_main:
                name += " – " + ", ".join(filter(None, [trip._days_label(), ", ".join(trip.level_ids.mapped("name"))]))
            trip.display_name = name

    def _days_label(self):
        self.ensure_one()
        days = bus_plan.weekdays(self.weekdays)
        if days == bus_plan.weekdays(bus_plan.SCHOOL_DAYS):
            return ""
        names = dict(self.env["algharb.school.slot"]._fields["weekday"]._description_selection(self.env))
        names["6"] = self.env._("Sunday")
        return " ".join(names[str(d)] for d in sorted(days))

    def _bus(self):
        self.ensure_one()
        return self.bus_id or self.route_id.bus_id

    def _days(self):
        self.ensure_one()
        return bus_plan.weekdays(self.weekdays)

    def _stop_time(self, stop):
        """The time this trip passes a stop (hours), or None: the stop's own time on the main trip, moved by as much
        as a special trip leaves earlier or later."""
        self.ensure_one()
        base = stop.pickup if self.direction == "to_school" else stop.dropoff
        main = self.route_id._main_trip(self.direction)
        return bus_plan.shifted(base, main.start, self.start, self.is_main or not main)

    def _pupil_time(self, student):
        """The time the pupil is picked up (to school) or dropped off (home) on this trip: their own time when the
        school set one, else their stop's; None when unknown."""
        self.ensure_one()
        stop = student.stop_id if self.direction == "to_school" else student.return_stop_id
        if not stop or stop.route_id != self.route_id:
            return None
        own = student.bus_pickup_time if self.direction == "to_school" else student.bus_dropoff_time
        if not own:
            return self._stop_time(stop)
        # The pupil's own time is on the main trip; a special trip moves it as it moves the stops.
        main = self.route_id._main_trip(self.direction)
        return bus_plan.shifted(own, main.start, self.start, self.is_main or not main)

    def _riders_by_days(self):
        """The route's pupils this way who take this trip on at least one of its days (for the seats)."""
        self.ensure_one()
        days = self._days()
        return self.route_id._riders(self.direction).filtered(
            lambda s: any(s._algharb_bus_trip(self.direction, d) == self for d in days))

    def _riders_on(self, day):
        """The pupils who take this trip on a date: its route's pupils whose trip that weekday is this one, except
        on a day without school for their level."""
        self.ensure_one()
        if day.weekday() not in self._days():
            return self.env["algharb.student"]
        pupils = self.route_id._riders(self.direction).filtered(
            lambda s: s._algharb_bus_trip(self.direction, day.weekday()) == self)
        Calendar = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)
        closed = {}
        for level in pupils.level_id:
            closed[level.id] = Calendar._algharb_closed_on(day, level)
        return pupils.filtered(lambda s: not closed.get(s.level_id.id))

    @api.constrains("weekdays", "level_ids", "is_main", "direction", "route_id", "retired")
    def _check_specials(self):
        for trip in self:
            if not trip._days():
                raise ValidationError(self.env._("The trip %s runs on no day.", trip.display_name))
            if trip.level_ids.filtered(lambda lv: lv.company_id != trip.company_id):
                raise ValidationError(self.env._("A level belongs to another school."))
            if trip.is_main and trip.level_ids:
                raise ValidationError(self.env._("The main trip is for every level."))
            if trip.retired:
                continue
            same = trip.route_id.trip_ids.filtered(lambda o: o != trip and o.direction == trip.direction and not o.retired)
            if trip.is_main and same.filtered("is_main"):
                raise ValidationError(self.env._("A route has one main trip each way."))
            for other in same.filtered(lambda o: not o.is_main and not trip.is_main):
                if bus_plan.specials_clash((trip._days(), set(trip.level_ids.ids)), (other._days(), set(other.level_ids.ids))):
                    raise ValidationError(self.env._(
                        "%(trip)s and %(other)s run on the same day for the same pupils: change their days or levels.",
                        trip=trip.display_name, other=other.display_name))

    @api.constrains("start", "end", "bus_id", "active", "weekdays", "retired")
    def _check_clash(self):
        for trip in self:
            if trip.bus_id and trip.bus_id.company_id != trip.company_id:
                raise ValidationError(self.env._("The bus belongs to another school."))
            if (trip.start or trip.end) and trip.end <= trip.start:
                raise ValidationError(self.env._("The trip %s must end after it starts.", trip.display_name))
        for trip in self.filtered(lambda t: t.active and not t.retired and t.end > t.start and t._bus()):
            bus = trip._bus()
            others = self.search([("company_id", "=", trip.company_id.id), ("id", "!=", trip.id), ("retired", "=", False),
                                  ("start", "<", trip.end), ("end", ">", trip.start)])
            # Two trips of a route the same way are never made together: one takes over from the other.
            clash = others.filtered(lambda o, b=bus: o._bus() == b and o._days() & trip._days() and not (
                o.route_id == trip.route_id and o.direction == trip.direction))[:1]
            if clash:
                raise ValidationError(self.env._(
                    "%(bus)s cannot make %(trip)s: it is on %(other)s at that time.",
                    bus=bus.name, trip=trip.display_name, other=clash.display_name))


class AlgharbSchoolStop(models.Model):
    _name = "algharb.school.stop"
    _description = "School Transport Stop"
    _order = "route_id, sequence, id"

    route_id = fields.Many2one("algharb.school.route", string="Route", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="route_id.company_id", store=True, index=True)
    name = fields.Char(string="Stop", required=True)
    sequence = fields.Integer(default=10)
    pickup = fields.Float(string="Morning Pick-up")
    dropoff = fields.Float(string="Afternoon Drop-off")
    family_id = fields.Many2one("res.partner", string="Family's Door", ondelete="set null", index=True,
                                help="A stop at a family's door (door-to-door bus): its children share it.")


class AlgharbSchoolMeal(models.Model):
    """A lunch a pupil took at the canteen. Pupils on the per-meal plan are billed for their meals of the month."""
    _name = "algharb.school.meal"
    _description = "Canteen Meal"
    _order = "date desc, id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    date = fields.Date(string="Date", required=True, index=True)

    _meal_uniq = models.Constraint("UNIQUE(student_id, date)", "One meal per pupil and day.")


class AlgharbSchoolMenu(models.Model):
    _name = "algharb.school.menu"
    _description = "Canteen Menu"
    _order = "date"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    date = fields.Date(string="Date", required=True, index=True)
    starter = fields.Char(string="Starter")
    main = fields.Char(string="Main Course")
    dessert = fields.Char(string="Dessert")
    note = fields.Char(string="Note")

    _menu_uniq = models.Constraint("UNIQUE(company_id, date)", "One menu per day.")


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    route_id = fields.Many2one("algharb.school.route", string="Morning Route", ondelete="set null", index=True,
                               tracking=True)
    stop_id = fields.Many2one("algharb.school.stop", string="Morning Stop", ondelete="set null", tracking=True)
    return_route_id = fields.Many2one("algharb.school.route", string="Afternoon Route", ondelete="set null", index=True,
                                      tracking=True, help="The route that takes the pupil home; it can differ from "
                                                          "the morning one (another address, after-school care).")
    return_stop_id = fields.Many2one("algharb.school.stop", string="Afternoon Stop", ondelete="set null", tracking=True)
    bus_pickup_time = fields.Float(string="Own Pick-up Time",
                                   help="The time the bus picks this pupil up in the morning, when it is not their "
                                        "stop's time (empty: the stop's time).")
    bus_dropoff_time = fields.Float(string="Own Drop-off Time",
                                    help="The time the bus drops this pupil off in the afternoon, when it is not their "
                                         "stop's time (empty: the stop's time).")
    canteen_plan = fields.Selection([("month", "Monthly Subscription"), ("meal", "Per Meal")], string="Canteen Plan",
                                    default="month", required=True, tracking=True)
    allergies = fields.Char(string="Allergies and Diet", groups="algharb_school_ma.group_school_user")
    meal_ids = fields.One2many("algharb.school.meal", "student_id", string="Meals")

    def write(self, vals):
        """A pupil moved to another stop loses the own time they had at the old one."""
        resets = {}
        for way, keys, time_field in (("to_school", ("route_id", "stop_id"), "bus_pickup_time"),
                                      ("home", ("return_route_id", "return_stop_id"), "bus_dropoff_time")):
            if time_field not in vals and any(k in vals for k in keys):
                stop_key = keys[1]
                new_stop = vals.get(stop_key) if stop_key in vals else None
                moved = self.filtered(lambda s, k=stop_key, n=new_stop: (n is not None and s[k].id != (n or False))
                                      or (keys[0] in vals and s[keys[0]].id != (vals[keys[0]] or False)))
                if moved:
                    resets[time_field] = moved
        res = super().write(vals)
        for time_field, moved in resets.items():
            moved.filtered(time_field).write({time_field: 0.0})
        return res

    @api.constrains("route_id", "stop_id", "return_route_id", "return_stop_id")
    def _check_stop(self):
        for student in self:
            if student.stop_id and student.stop_id.route_id != student.route_id:
                raise ValidationError(self.env._("The stop is not on the pupil's route."))
            if student.return_stop_id and student.return_stop_id.route_id != student.return_route_id:
                raise ValidationError(self.env._("The stop is not on the pupil's route."))

    def _algharb_bus_trip(self, direction, weekday):
        """The trip the pupil takes on a weekday (0 Monday) one way, or an empty record (no bus that day)."""
        self.ensure_one()
        route = self.route_id if direction == "to_school" else self.return_route_id
        Trip = self.env["algharb.school.trip"]
        if not route or not route.active:
            return Trip
        trips = route._trips(direction)
        found = bus_plan.pick_trip([(t.id, t.is_main, t._days(), set(t.level_ids.ids)) for t in trips], weekday,
                                   self.level_id.id)
        return trips.filtered(lambda t: t.id == found)

    def _algharb_transport_fee(self):
        """The monthly transport fee of the pupil: the higher fee of its two routes, else the school's."""
        self.ensure_one()
        return max(self.route_id.fee, self.return_route_id.fee) or self.company_id.algharb_school_transport_fee


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_meal_price = fields.Monetary(string="Canteen Meal Price", currency_field="currency_id",
                                                help="Billed per meal taken to pupils on the per-meal plan.")
