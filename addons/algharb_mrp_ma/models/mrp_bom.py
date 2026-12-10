from odoo import api, models
from odoo.exceptions import UserError


def _number(env, value, positive=True):
    try:
        number = float(value or 0)
    except (TypeError, ValueError) as e:
        raise UserError(env._("Quantities must be positive numbers.")) from e
    if number < 0 or (positive and not number):
        raise UserError(env._("Quantities must be positive numbers."))
    return number


class MrpBom(models.Model):
    _inherit = "mrp.bom"

    @api.model
    def _algharb_check_user(self, manager=False):
        group = "mrp.group_mrp_manager" if manager else "mrp.group_mrp_user"
        if not self.env.user.has_group(group):
            raise UserError(self.env._("Only manufacturing administrators can change bills of materials.") if manager
                            else self.env._("You do not have access to Manufacturing."))

    def _algharb_product(self):
        self.ensure_one()
        return self.product_id or self.product_tmpl_id.product_variant_id

    def _algharb_unit_cost(self):
        """Cost of one unit of the product from its components' costs (Odoo's own BoM cost)."""
        self.ensure_one()
        product = self._algharb_product()
        return product._compute_bom_price(self) if product else 0.0

    def _algharb_row(self):
        self.ensure_one()
        product = self._algharb_product()
        cost = self._algharb_unit_cost()
        return {
            "id": self.id, "code": self.code or "",
            "product": {"id": product.id, "name": product.name, "code": product.default_code or "",
                        "tracking": product.tracking},
            "qty": self.product_qty, "uom": self.product_uom_id.name, "components": len(self.bom_line_ids),
            "unit_cost": self.company_id.currency_id.round(cost) if self.company_id else cost,
            "price": product.list_price,
        }

    @api.model
    def _algharb_domain(self, query=""):
        domain = [("type", "=", "normal"), ("company_id", "in", [self.env.company.id, False])]
        query = (query or "").strip()
        if query:
            domain += ["|", "|", ("code", "ilike", query), ("product_tmpl_id.name", "ilike", query),
                       ("product_tmpl_id.default_code", "ilike", query)]
        return domain

    @api.model
    def algharb_boms(self, query="", offset=0, limit=50):
        """Bills of materials of the company: product, quantity made, components and unit cost."""
        self._algharb_check_user()
        domain = self._algharb_domain(query)
        boms = self.search(domain, offset=int(offset or 0), limit=min(int(limit or 50), 200),
                           order="product_tmpl_id, sequence, id")
        return {"rows": [b._algharb_row() for b in boms], "total": self.search_count(domain),
                "can_manage": self.env.user.has_group("mrp.group_mrp_manager"),
                "currency": self.env.company.currency_id.name}

    def algharb_bom_detail(self):
        """A bill of materials with each component's quantity and cost, and the orders made from it."""
        self.ensure_one()
        self._algharb_check_user()
        currency = self.env.company.currency_id
        lines = []
        for line in self.bom_line_ids:
            unit = line.product_id.uom_id._compute_price(line.product_id.standard_price, line.product_uom_id)
            lines.append({
                "id": line.id, "product": {"id": line.product_id.id, "name": line.product_id.name,
                                           "code": line.product_id.default_code or "",
                                           "tracking": line.product_id.tracking},
                "qty": line.product_qty, "uom": line.product_uom_id.name,
                "unit_cost": currency.round(unit), "cost": currency.round(unit * line.product_qty),
            })
        Production = self.env["mrp.production"]
        return {
            **self._algharb_row(), "lines": lines, "active": self.active,
            "total_cost": currency.round(sum(l["cost"] for l in lines)),
            "productions": Production.search_count([("bom_id", "=", self.id)]),
            "open_productions": Production.search_count([("bom_id", "=", self.id),
                                                         ("state", "in", ("confirmed", "progress", "to_close"))]),
            "can_manage": self.env.user.has_group("mrp.group_mrp_manager"),
            "currency": currency.name,
        }

    @api.model
    def algharb_mrp_products(self, query="", limit=20):
        """Products that can be made or used as components (stocked goods), with cost and unit."""
        self._algharb_check_user()
        domain = [("type", "=", "consu"), ("company_id", "in", [self.env.company.id, False])]
        query = (query or "").strip()
        if query:
            domain += ["|", "|", ("name", "ilike", query), ("default_code", "ilike", query), ("barcode", "=", query)]
        products = self.env["product.product"].search(domain, limit=min(int(limit or 20), 50), order="default_code, name")
        return [{"id": p.id, "name": p.name, "code": p.default_code or "", "uom": p.uom_id.name,
                 "cost": p.standard_price, "tracking": p.tracking, "is_storable": p.is_storable} for p in products]

    @api.model
    def algharb_bom_save(self, vals):
        """Creates a bill of materials, or replaces one's quantity and components. vals: id (to change one),
        product_id, quantity (made by the components, 1 by default), code, lines [{product_id, qty}].
        Returns its id."""
        self._algharb_check_user(manager=True)
        Product = self.env["product.product"]
        bom = self.browse(int(vals["id"])).exists() if vals.get("id") else self.browse()
        if vals.get("id") and (not bom or bom.company_id not in (self.env.company, self.env["res.company"])):
            raise UserError(self.env._("This bill of materials does not exist."))
        product = Product.browse(int(vals.get("product_id") or 0)).exists()
        if not product:
            raise UserError(self.env._("Choose the product to make."))
        quantity = _number(self.env, vals.get("quantity") or 1)
        components, seen = [], set()
        for entry in vals.get("lines") or []:
            component = Product.browse(int(entry.get("product_id") or 0)).exists()
            if not component:
                raise UserError(self.env._("Choose a product on each component line."))
            if component == product:
                raise UserError(self.env._("A product cannot be a component of itself."))
            if component.id in seen:
                raise UserError(self.env._("%s is entered twice.", component.display_name))
            seen.add(component.id)
            components.append((component, _number(self.env, entry.get("qty"))))
        if not components:
            raise UserError(self.env._("Add at least one component."))
        values = {
            "product_tmpl_id": product.product_tmpl_id.id, "product_id": product.id, "product_qty": quantity,
            "product_uom_id": product.uom_id.id, "code": (vals.get("code") or "").strip()[:64] or False,
            "type": "normal", "consumption": "flexible", "company_id": self.env.company.id,
            "bom_line_ids": [(5, 0, 0)] + [(0, 0, {"product_id": c.id, "product_qty": q, "product_uom_id": c.uom_id.id})
                                           for c, q in components],
        }
        if bom:
            bom.write(values)
        else:
            if product.type != "consu" or not product.is_storable:
                product.is_storable = True
            bom = self.create(values)
        return bom.id

    def algharb_bom_archive(self, active=False):
        """Archives a bill of materials (no new orders from it), or restores it."""
        self.ensure_one()
        self._algharb_check_user(manager=True)
        self.active = bool(active)
        return self.algharb_bom_detail()
