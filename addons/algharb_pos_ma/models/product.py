from odoo import api, models


class ProductProduct(models.Model):
    _inherit = "product.product"

    def _algharb_row(self, min_qty):
        return {**super()._algharb_row(min_qty), "shelf": self.pos_categ_ids[:1].name or ""}

    @api.model
    def _algharb_shelf(self, name):
        """The till's category of that name, created the first time it is used."""
        name = (name or "").strip()[:64]
        Category = self.env["pos.category"].sudo()
        if not name:
            return Category
        return Category.search([("name", "=ilike", name)], limit=1) or Category.create({"name": name})

    @api.model
    def algharb_shelves(self):
        """The names of the till's categories, for the product form."""
        return self.env["pos.category"].sudo().search([]).mapped("name")

    @api.model
    def _algharb_product_values(self, vals):
        values = super()._algharb_product_values(vals)
        if "shelf" in vals:
            values["pos_categ_ids"] = [(6, 0, self._algharb_shelf(vals["shelf"]).ids)]
        return values
