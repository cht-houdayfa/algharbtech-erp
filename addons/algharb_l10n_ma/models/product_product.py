from odoo import api, models
from odoo.fields import Domain


class ProductProduct(models.Model):
    _inherit = "product.product"

    @api.model
    def algharb_product_search(self, query="", usage="sale", limit=8):
        """Products a frontend document line can use, with what the line needs to prefill itself.

        usage "sale": sellable products, sale price and sale VAT; "purchase": purchasable products, cost and
        purchase VAT, plus the nature (goods or services) that the VAT deduction statement needs.
        """
        query = (query or "").strip()[:100]
        purchase = usage == "purchase"
        domain = Domain("active", "=", True)
        if purchase and "purchase_ok" in self._fields:
            domain &= Domain("purchase_ok", "=", True)
        elif not purchase:
            domain &= Domain("sale_ok", "=", True)
        frontend = self.env.ref("algharb_sale_ma.product_frontend_line", raise_if_not_found=False)
        if frontend:
            domain &= Domain("id", "!=", frontend.id)
        if query:
            domain &= Domain("name", "ilike", query) | Domain("default_code", "ilike", query) | Domain("barcode", "=", query)
        products = self.search(domain, order="default_code, name, id", limit=min(max(int(limit or 8), 1), 50))
        stock = "qty_available" in self._fields
        company = self.env.company
        result = []
        for product in products:
            # sudo: only the rate is returned, and users without accounting rights cannot read taxes.
            taxed = product.sudo()
            taxes = (taxed.supplier_taxes_id if purchase else taxed.taxes_id).filtered(
                lambda t: t.company_id == company and t.amount_type == "percent")
            result.append({
                "id": product.id,
                "name": product.name,
                "code": product.default_code or "",
                "price": product.standard_price if purchase else product.lst_price,
                "vat": taxes[:1].amount / 100 if taxes else None,  # None: no VAT set on the product
                "nature": "services" if product.type == "service" else "goods",
                "uom": product.uom_id.name,
                "qty": product.qty_available if stock and product.is_storable else None,
            })
        return result
