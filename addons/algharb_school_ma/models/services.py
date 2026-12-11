from odoo import api, fields, models
from odoo.exceptions import ValidationError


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
            missing = {"to_school", "home"} - set(route.trip_ids.mapped("direction"))
            if missing:
                self.env["algharb.school.trip"].create([{"route_id": route.id, "direction": d} for d in sorted(missing)])
        return routes

    def _riders(self, direction):
        """The enrolled pupils of the route's trip in this direction."""
        self.ensure_one()
        pupils = self.student_ids if direction == "to_school" else self.return_student_ids
        return pupils.filtered(lambda s: s.state == "enrolled")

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
    """One run of a route: the morning trip to school or the afternoon trip home. Each trip has its own bus (the
    route's by default) and time window, so one bus can make several trips a day as long as they do not overlap."""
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

    _direction_uniq = models.Constraint("UNIQUE(route_id, direction)", "A route has one trip each way.")

    @api.depends("route_id.name", "direction")
    def _compute_display_name(self):
        labels = dict(self._fields["direction"]._description_selection(self.env))
        for trip in self:
            trip.display_name = "%s (%s)" % (trip.route_id.name or "", labels.get(trip.direction, ""))

    def _bus(self):
        self.ensure_one()
        return self.bus_id or self.route_id.bus_id

    @api.constrains("start", "end", "bus_id", "active")
    def _check_clash(self):
        for trip in self:
            if trip.bus_id and trip.bus_id.company_id != trip.company_id:
                raise ValidationError(self.env._("The bus belongs to another school."))
            if (trip.start or trip.end) and trip.end <= trip.start:
                raise ValidationError(self.env._("The trip %s must end after it starts.", trip.display_name))
        for trip in self.filtered(lambda t: t.active and t.end > t.start and t._bus()):
            bus = trip._bus()
            others = self.search([("company_id", "=", trip.company_id.id), ("id", "!=", trip.id),
                                  ("start", "<", trip.end), ("end", ">", trip.start)])
            clash = others.filtered(lambda o, b=bus: o._bus() == b)[:1]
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
    canteen_plan = fields.Selection([("month", "Monthly Subscription"), ("meal", "Per Meal")], string="Canteen Plan",
                                    default="month", required=True, tracking=True)
    allergies = fields.Char(string="Allergies and Diet")
    meal_ids = fields.One2many("algharb.school.meal", "student_id", string="Meals")

    @api.constrains("route_id", "stop_id", "return_route_id", "return_stop_id")
    def _check_stop(self):
        for student in self:
            if student.stop_id and student.stop_id.route_id != student.route_id:
                raise ValidationError(self.env._("The stop is not on the pupil's route."))
            if student.return_stop_id and student.return_stop_id.route_id != student.return_route_id:
                raise ValidationError(self.env._("The stop is not on the pupil's route."))

    def _algharb_transport_fee(self):
        """The monthly transport fee of the pupil: the higher fee of its two routes, else the school's."""
        self.ensure_one()
        return max(self.route_id.fee, self.return_route_id.fee) or self.company_id.algharb_school_transport_fee


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_meal_price = fields.Monetary(string="Canteen Meal Price", currency_field="currency_id",
                                                help="Billed per meal taken to pupils on the per-meal plan.")
