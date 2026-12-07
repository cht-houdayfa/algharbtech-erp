from odoo import api, models
from odoo.exceptions import UserError


class SaleOrder(models.Model):
    _inherit = "sale.order"

    @api.model
    def algharb_frontend_product(self):
        """Product used for the free-text lines of the web frontend."""
        product = self.env.ref("algharb_sale_ma.product_frontend_line", raise_if_not_found=False)
        if not product:
            raise UserError(self.env._("The product for frontend lines is missing. Update the Algharb Sales module."))
        return product.id

    def algharb_create_invoice(self):
        """Invoice what can be invoiced on confirmed orders; returns the new invoice ids.

        The frontend calls this instead of the down-payment wizard, which needs a form view.
        """
        if any(order.state != "sale" for order in self):
            raise UserError(self.env._("Only confirmed orders can be invoiced."))
        to_invoice = self.filtered(lambda o: o.invoice_status == "to invoice")
        if not to_invoice:
            raise UserError(self.env._("There is nothing left to invoice on this order."))
        return to_invoice._create_invoices().ids


class SaleOrderLine(models.Model):
    _inherit = "sale.order.line"

    def _prepare_invoice_line(self, **optional_values):
        values = super()._prepare_invoice_line(**optional_values)
        # Free-text lines: the description is the whole label, without the placeholder product name.
        frontend_product = self.env.ref("algharb_sale_ma.product_frontend_line", raise_if_not_found=False)
        if frontend_product and self.product_id == frontend_product and not self.display_type:
            values["name"] = self.name
        return values
