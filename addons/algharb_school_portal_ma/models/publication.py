from odoo import fields, models


class AlgharbSchoolPublication(models.Model):
    """A class's marks of a term, published to the parents by the director."""
    _name = "algharb.school.publication"
    _description = "Published Term Results"
    _order = "id desc"

    class_id = fields.Many2one("algharb.school.class", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True)
    term = fields.Selection([("1", "First Term"), ("2", "Second Term")], required=True)
    user_id = fields.Many2one("res.users", "Published by", default=lambda self: self.env.user)
    published_on = fields.Datetime(default=fields.Datetime.now)

    _class_term_unique = models.Constraint("UNIQUE(class_id, term)", "These results are already published.")
