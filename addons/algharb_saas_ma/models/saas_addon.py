from odoo import api, fields, models


class SaasAddon(models.Model):
    """A paid option a company takes on top of its plan, such as phone clock-in."""
    _name = "algharb.saas.addon"
    _description = "Subscription option"
    _order = "sequence, id"

    name = fields.Char(required=True, translate=True)
    code = fields.Char(required=True, help="What the company's own database reads to open the option.")
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    price = fields.Monetary("Monthly price (excl. VAT)", currency_field="currency_id",
                            help="0: included, nothing is invoiced for it.")
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id, required=True)
    per_employee = fields.Boolean("Price per enrolled employee",
                                  help="Multiplied by the number of employees the company has opened the option to.")
    product_id = fields.Many2one("product.product", "Invoiced product", required=True)

    _code_unique = models.Constraint("UNIQUE(code)", "The option code must be unique.")
