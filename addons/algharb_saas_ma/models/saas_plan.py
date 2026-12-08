from odoo import api, fields, models


class SaasPlan(models.Model):
    _name = "algharb.saas.plan"
    _description = "Subscription plan"
    _order = "sequence, id"

    name = fields.Char(required=True, translate=True)
    code = fields.Char(required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    price = fields.Monetary("Monthly price (excl. VAT)", currency_field="currency_id", required=True)
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id, required=True)
    max_users = fields.Integer("Users included", required=True, default=5)
    features = fields.Text(translate=True, help="One feature per line, shown on the pricing page.")
    product_id = fields.Many2one("product.product", "Invoiced product", required=True)

    _code_unique = models.Constraint("UNIQUE(code)", "The plan code must be unique.")

    @api.model
    def algharb_public_plans(self):
        """The plans for the public pricing page, in the caller's language."""
        return [{
            "code": plan.code,
            "name": plan.name,
            "price": plan.price,
            "maxUsers": plan.max_users,
            "features": [line.strip() for line in (plan.features or "").splitlines() if line.strip()],
        } for plan in self.sudo().search([])]
