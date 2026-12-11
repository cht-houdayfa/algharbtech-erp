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
    student_ids = fields.One2many("algharb.student", "route_id", string="Pupils")
    active = fields.Boolean(default=True)

    _name_uniq = models.Constraint("UNIQUE(company_id, name)", "This route already exists.")

    @api.constrains("bus_id", "company_id")
    def _check_bus(self):
        for route in self:
            if route.bus_id and route.bus_id.company_id != route.company_id:
                raise ValidationError(self.env._("The bus belongs to another school."))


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

    route_id = fields.Many2one("algharb.school.route", string="Bus Route", ondelete="set null", index=True, tracking=True)
    stop_id = fields.Many2one("algharb.school.stop", string="Bus Stop", ondelete="set null", tracking=True)
    canteen_plan = fields.Selection([("month", "Monthly Subscription"), ("meal", "Per Meal")], string="Canteen Plan",
                                    default="month", required=True, tracking=True)
    allergies = fields.Char(string="Allergies and Diet")
    meal_ids = fields.One2many("algharb.school.meal", "student_id", string="Meals")

    @api.constrains("route_id", "stop_id")
    def _check_stop(self):
        for student in self:
            if student.stop_id and student.stop_id.route_id != student.route_id:
                raise ValidationError(self.env._("The stop is not on the pupil's route."))

    def _algharb_transport_fee(self):
        """The monthly transport fee of the pupil: its route's fee, else the school's."""
        self.ensure_one()
        return self.route_id.fee or self.company_id.algharb_school_transport_fee


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_meal_price = fields.Monetary(string="Canteen Meal Price", currency_field="currency_id",
                                                help="Billed per meal taken to pupils on the per-meal plan.")
