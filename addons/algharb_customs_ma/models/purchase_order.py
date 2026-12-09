from odoo import fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import float_round

VAT_RATES = (0, 10, 20)


def _amount(value, label, env, required=False):
    try:
        amount = float(value or 0)
    except (TypeError, ValueError):
        raise UserError(env._("%(field)s must be a number.", field=label)) from None
    if amount < 0:
        raise UserError(env._("%(field)s cannot be negative.", field=label))
    if required and not amount:
        raise UserError(env._("%(field)s must be greater than zero.", field=label))
    return float_round(amount, precision_digits=2)


class PurchaseOrder(models.Model):
    _inherit = "purchase.order"

    algharb_customs_bill_ids = fields.One2many("account.move", "algharb_customs_po_id", string="Customs Bills")

    def _algharb_check_customs_rights(self):
        user = self.env.user
        if not (user.has_group("purchase.group_purchase_user") and user.has_group("account.group_account_invoice")):
            raise AccessError(self.env._("Recording a customs clearance needs purchase and billing rights."))

    def _algharb_customs_value_mad(self):
        """The order's untaxed amount in dirhams at today's rate: the usual starting point of the customs value."""
        self.ensure_one()
        company = self.company_id
        return self.currency_id._convert(self.amount_untaxed, company.currency_id, company, fields.Date.context_today(self))

    def _algharb_received_moves(self):
        return self.picking_ids.filtered(
            lambda p: p.picking_type_code == "incoming" and p.state == "done").move_ids.filtered(
            lambda m: m.state == "done" and m.product_id.is_storable)

    def algharb_customs_overview(self):
        """Customs clearances of the order and what the form needs, for the frontend order page."""
        self.ensure_one()
        bills = self.algharb_customs_bill_ids.sorted("id")
        return {
            "can_clear": self.state == "purchase" and bool(self.picking_ids.filtered(
                lambda p: p.picking_type_code == "incoming" and p.state == "done")),
            "suggested_value": float_round(self._algharb_customs_value_mad(), precision_digits=2),
            "clearances": [{
                "bill_id": bill.id,
                "bill": bill.name,
                "dum": bill.algharb_dum,
                "date": fields.Date.to_string(bill.invoice_date),
                "duty": sum(bill.invoice_line_ids.filtered(lambda l: l.is_landed_costs_line).mapped("price_subtotal")),
                "vat": sum(bill.line_ids.filtered("tax_line_id").mapped("balance")),
                "total": bill.amount_total,
                "payment_state": bill.payment_state,
                "landed_cost": bill.sudo().landed_costs_ids[:1].name or False,
            } for bill in bills],
        }

    def algharb_customs_clearance(self, dum, date, customs_value, duty, fees=0, vat_rate=20):
        """Records the customs clearance (DUM) of the received goods of an import order.

        Creates and posts a bill to customs (ADII), in dirhams, with:
        - the import duty and the transit fees, as landed costs;
        - the import VAT on (customs value + duty), deductible once the bill is paid. Its base is
          booked and reversed on the same account, so the bill only carries the VAT itself.
        Then spreads the duty and fees over the received products by value (Odoo landed costs), which
        raises their average cost. Returns the bill id.
        """
        self.ensure_one()
        self._algharb_check_customs_rights()
        env = self.env
        if self.state != "purchase":
            raise UserError(env._("Only confirmed purchase orders can be cleared through customs."))
        moves = self._algharb_received_moves()
        received = self.picking_ids.filtered(lambda p: p.picking_type_code == "incoming" and p.state == "done")
        if not received:
            raise UserError(env._("Receive the goods before recording their customs clearance."))
        dum = (dum or "").strip()[:32]
        if not dum:
            raise UserError(env._("Enter the DUM number of the customs declaration."))
        day = fields.Date.to_date(date) if date else fields.Date.context_today(self)
        if day > fields.Date.context_today(self):
            raise UserError(env._("The clearance date cannot be in the future."))
        value = _amount(customs_value, env._("The customs value"), env, required=True)
        duty = _amount(duty, env._("The import duty"), env)
        fees = _amount(fees, env._("The transit fees"), env)
        try:
            rate = int(vat_rate)
        except (TypeError, ValueError):
            rate = -1
        if rate not in VAT_RATES:
            raise UserError(env._("The import VAT rate must be 0%, 10% or 20%."))
        wrong = moves.product_id.filtered(lambda p: p.cost_method not in ("fifo", "average"))
        if (duty or fees) and wrong:
            raise UserError(env._(
                "Customs costs can only be added to the cost of products valued at average cost (CMUP) or FIFO. "
                "Change the costing method of: %(categories)s.",
                categories=", ".join(wrong.categ_id.mapped("display_name"))))

        lines = []
        if duty:
            lines.append({"product_id": env.ref("algharb_customs_ma.product_import_duty").id,
                          "name": env._("Import duty - DUM %(dum)s", dum=dum), "quantity": 1, "price_unit": duty,
                          "tax_ids": [(5, 0, 0)], "is_landed_costs_line": True})
        if fees:
            lines.append({"product_id": env.ref("algharb_customs_ma.product_import_fees").id,
                          "name": env._("Transit and clearance fees - DUM %(dum)s", dum=dum), "quantity": 1,
                          "price_unit": fees, "tax_ids": [(5, 0, 0)], "is_landed_costs_line": True})
        if rate:
            tax_id = self.company_id.algharb_ma_purchase_taxes().get(f"goods_{rate}")
            if not tax_id:
                raise UserError(env._("The %(rate)s%% purchase VAT on goods is not active in this company.", rate=rate))
            base = float_round(value + duty, precision_digits=2)
            base_product = env.ref("algharb_customs_ma.product_import_vat_base")
            label = env._("Import VAT base (customs value + duty) - DUM %(dum)s", dum=dum)
            lines.append({"product_id": base_product.id, "name": label, "quantity": 1, "price_unit": base,
                          "tax_ids": [(6, 0, [tax_id])]})
            lines.append({"product_id": base_product.id, "name": label, "quantity": -1, "price_unit": base,
                          "tax_ids": [(5, 0, 0)]})
        if not lines:
            raise UserError(env._("Enter the import duty, the fees or the import VAT."))

        bill = env["account.move"].with_company(self.company_id).create({
            "move_type": "in_invoice",
            "partner_id": env.ref("algharb_customs_ma.partner_adii").id,
            "currency_id": self.company_id.currency_id.id,
            "invoice_date": day,
            "ref": f"DUM {dum}",
            "algharb_dum": dum,
            "algharb_customs_po_id": self.id,
            "invoice_origin": self.name,
            "invoice_line_ids": [(0, 0, vals) for vals in lines],
        })
        bill.action_post()

        if (duty or fees) and moves:
            # Landed costs need stock rights the buyer may not have; the bill above is what authorises them.
            cost = env["stock.landed.cost"].sudo().with_company(self.company_id).create({
                "vendor_bill_id": bill.id,
                "date": day,
                "picking_ids": [(6, 0, received.ids)],
                "cost_lines": [(0, 0, {
                    "product_id": line.product_id.id,
                    "name": line.name,
                    "account_id": line.account_id.id,
                    "price_unit": line.price_subtotal,
                    "split_method": line.product_id.split_method_landed_cost or "by_current_cost_price",
                }) for line in bill.invoice_line_ids.filtered("is_landed_costs_line")],
            })
            cost.compute_landed_cost()
            cost.button_validate()
        self.message_post(body=env._("Customs clearance DUM %(dum)s recorded: bill %(bill)s.", dum=dum, bill=bill.name))
        return bill.id
