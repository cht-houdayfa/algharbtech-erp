from odoo import api, fields, models
from odoo.exceptions import ValidationError


class AlgharbAttendanceSite(models.Model):
    """A place of the company where phone clock-in is accepted."""
    _name = "algharb.attendance.site"
    _description = "Attendance site"
    _order = "name"

    name = fields.Char(required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    latitude = fields.Float(digits=(9, 6), required=True)
    longitude = fields.Float(digits=(9, 6), required=True)
    radius = fields.Integer("Radius (metres)", required=True, default=100)
    active = fields.Boolean(default=True)

    @api.constrains("latitude", "longitude", "radius")
    def _check_place(self):
        for site in self:
            if not (-90 <= site.latitude <= 90 and -180 <= site.longitude <= 180) or not (site.latitude or site.longitude):
                raise ValidationError(self.env._("Enter the site's position (latitude and longitude)."))
            if not 30 <= site.radius <= 2000:
                raise ValidationError(self.env._("The radius goes from 30 to 2000 metres."))

    def _algharb_values(self):
        return [{"id": s.id, "lat": s.latitude, "lon": s.longitude, "radius": s.radius} for s in self]

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "name": self.name, "latitude": self.latitude, "longitude": self.longitude,
                "radius": self.radius}
