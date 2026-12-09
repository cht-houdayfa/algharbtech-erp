from odoo import api, models
from odoo.exceptions import AccessError, UserError


class SaleOrder(models.Model):
    _inherit = "sale.order"

    @api.model
    def algharb_frontend_product(self):
        """Product used for the free-text lines of the web frontend."""
        product = self.env.ref("algharb_sale_ma.product_frontend_line", raise_if_not_found=False)
        if not product:
            raise UserError(self.env._("The product for frontend lines is missing. Update the Algharb Sales module."))
        return product.id

    @api.model
    def algharb_currency_pricelist(self, code):
        """Pricelist that puts a quotation in the given currency (export sales).

        Odoo takes an order's currency from its pricelist. Salespeople may not create pricelists,
        so one per currency is created here, without price rules: prices are typed on the lines.
        Returns False for the company's own currency.
        """
        if not self.env.user.has_group("sales_team.group_sale_salesman"):
            raise AccessError(self.env._("Only salespeople can prepare quotations."))
        company = self.env.company
        currency = self.env["res.currency"].search([("name", "=", str(code or "").upper())], limit=1)
        if not currency:
            raise UserError(self.env._("The currency %(code)s is not active. Activate it on the exchange rates screen first.", code=code))
        if currency == company.currency_id:
            return False
        Pricelist = self.env["product.pricelist"].sudo().with_company(company)
        pricelist = Pricelist.search([
            ("currency_id", "=", currency.id), ("company_id", "in", [company.id, False]),
        ], order="company_id desc, id", limit=1)
        if not pricelist:
            pricelist = Pricelist.create({"name": currency.name, "currency_id": currency.id, "company_id": company.id})
        return pricelist.id

    def algharb_create_invoice(self):
        """Invoice what can be invoiced on confirmed orders; returns the new invoice ids.

        The frontend calls this instead of the down-payment wizard, which needs a form view.
        """
        if any(order.state != "sale" for order in self):
            raise UserError(self.env._("Only confirmed orders can be invoiced."))
        to_invoice = self.filtered(lambda o: o.invoice_status == "to invoice")
        if not to_invoice:
            raise UserError(self.env._("There is nothing left to invoice on this order."))
        # final: goods returned after invoicing give a credit note (negative quantities to invoice).
        return to_invoice._create_invoices(final=True).ids


class SaleOrderLine(models.Model):
    _inherit = "sale.order.line"

    def _prepare_invoice_line(self, **optional_values):
        values = super()._prepare_invoice_line(**optional_values)
        # Free-text lines: the description is the whole label, without the placeholder product name.
        frontend_product = self.env.ref("algharb_sale_ma.product_frontend_line", raise_if_not_found=False)
        if frontend_product and self.product_id == frontend_product and not self.display_type:
            values["name"] = self.name
        return values
