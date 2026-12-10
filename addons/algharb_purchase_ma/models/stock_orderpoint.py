from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError


class StockWarehouseOrderpoint(models.Model):
    _inherit = "stock.warehouse.orderpoint"

    # Replenishment for the Algharb frontend: what each warehouse must order (Odoo's own
    # replenishment report: minimum quantities, and forecasts going below zero), then one
    # request for quotation per supplier.

    def _algharb_check(self):
        user = self.env.user
        if not (user.has_group("purchase.group_purchase_user") and user.has_group("stock.group_stock_user")):
            raise AccessError(self.env._("Only purchase users with inventory access can reorder stock."))

    def _algharb_supplier(self):
        """The supplier price list line Odoo will buy from: the one chosen, else the product's best."""
        self.ensure_one()
        if self.supplier_id:
            return self.supplier_id
        return self.env["stock.rule"]._get_matching_supplier(
            self.product_id, self.qty_to_order, self.product_uom, self.company_id, {})

    def _algharb_row(self):
        self.ensure_one()
        supplier = self._algharb_supplier()
        return {
            "id": self.id,
            "product_id": self.product_id.id,
            "product": self.product_id.name,
            "code": self.product_id.default_code or "",
            "warehouse_id": self.warehouse_id.id,
            "warehouse": self.warehouse_id.name,
            "on_hand": self.qty_on_hand,
            "forecast": self.qty_forecast,
            "min": self.product_min_qty,
            "max": self.product_max_qty,
            "qty": self.qty_to_order,
            "uom": self.product_uom.name,
            # "min": a minimum quantity set by the company; "forecast": orders to deliver exceed the stock.
            "reason": "min" if self.trigger == "auto" or self.product_min_qty else "forecast",
            "supplier_id": supplier.partner_id.id or False,
            "supplier": supplier.partner_id.name or "",
            "price": supplier.price if supplier else self.product_id.standard_price,
            "currency": (supplier.currency_id or self.company_id.currency_id).name,
        }

    @api.model
    def algharb_replenishment(self, warehouse_id=False):
        """Products to order, per warehouse, with the supplier Odoo would buy from."""
        self._algharb_check()
        company = self.env.company
        # Odoo's replenishment report: adds a manual rule for each product whose forecast goes below zero.
        self.sudo().with_company(company)._get_orderpoint_action()
        domain = [("company_id", "=", company.id), ("product_id.active", "=", True)]
        if warehouse_id:
            domain.append(("warehouse_id", "=", int(warehouse_id)))
        points = self.search(domain, order="warehouse_id, id").filtered(lambda p: p.qty_to_order > 0)
        suppliers = self.env["res.partner"].search_read(
            [("supplier_rank", ">", 0), ("company_id", "in", (False, company.id)), ("is_company", "=", True)],
            ["name"], order="name", limit=300)
        return {
            "rows": [p._algharb_row() for p in points],
            "suppliers": [{"id": s["id"], "name": s["name"]} for s in suppliers],
        }

    @api.model
    def algharb_replenish(self, lines):
        """Orders the given quantities: Odoo groups them into one draft RFQ per supplier.

        lines: [{"id": rule id, "qty": quantity, "supplier_id": optional partner id}].
        Returns the requests for quotation created or completed.
        """
        self._algharb_check()
        company = self.env.company
        if not lines:
            raise UserError(self.env._("Choose at least one product to order."))
        points = self.browse()
        for line in lines:
            point = self.browse(int(line.get("id") or 0)).exists()
            if not point or point.company_id != company:
                raise UserError(self.env._("A product is no longer to reorder. Reload the page."))
            product = point.product_id
            try:
                qty = float(line.get("qty") or 0)
            except (TypeError, ValueError):
                qty = 0
            if qty <= 0:
                raise UserError(self.env._("Enter a positive quantity for %s.", product.display_name))
            buy = point.warehouse_id.sudo().buy_pull_id.route_id
            if not buy:
                raise UserError(self.env._("The warehouse %s does not buy from suppliers.", point.warehouse_id.name))
            vals = {"route_id": buy.id}
            partner_id = line.get("supplier_id")
            if partner_id:
                partner = self.env["res.partner"].browse(int(partner_id)).exists()
                if not partner or partner.company_id not in (company, self.env["res.company"]):
                    raise UserError(self.env._("Choose a supplier of the company."))
                info = product.seller_ids.filtered(
                    lambda s: s.partner_id == partner and s.company_id in (company, self.env["res.company"])
                    and (not s.product_id or s.product_id == product))[:1]
                if not info:
                    info = self.env["product.supplierinfo"].create({
                        "partner_id": partner.id, "product_tmpl_id": product.product_tmpl_id.id,
                        "price": product.standard_price, "company_id": company.id,
                    })
                vals["supplier_id"] = info.id
            elif not point._algharb_supplier():
                raise UserError(self.env._("Choose a supplier for %s.", product.display_name))
            point.sudo().write(vals)
            point.sudo().qty_to_order = qty
            points |= point
        since = fields.Datetime.now()
        products = points.product_id
        points.sudo().with_company(company).action_replenish()
        lines = self.env["purchase.order.line"].search([
            ("company_id", "=", company.id), ("product_id", "in", products.ids),
            ("order_id.state", "in", ("draft", "sent")), ("write_date", ">=", since),
        ])
        return [{
            "id": order.id, "name": order.name, "supplier": order.partner_id.name,
            "amount": order.amount_total, "currency": order.currency_id.name, "lines": len(order.order_line),
        } for order in lines.order_id.sorted("id")]
