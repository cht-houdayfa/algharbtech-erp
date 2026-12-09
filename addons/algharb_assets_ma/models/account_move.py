from odoo import fields, models
from odoo.exceptions import UserError


class AccountChartTemplate(models.AbstractModel):
    _inherit = "account.chart.template"

    def _post_load_data(self, template_code, company, template_data):
        result = super()._post_load_data(template_code, company, template_data)
        if template_code == "ma":
            self.env["algharb.asset.category"]._algharb_ensure_defaults(company)
            company._algharb_activate_ma_asset_taxes()
        return result


class AccountMoveLine(models.Model):
    _inherit = "account.move.line"

    algharb_asset_category_id = fields.Many2one(
        "algharb.asset.category", string="Fixed asset category", index="btree_not_null",
        help="On a vendor bill line: the fixed asset created for this line when the bill is posted.",
    )


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_asset_ids = fields.One2many("algharb.asset", "bill_id", string="Fixed assets")

    def _post(self, soft=True):
        posted = super()._post(soft=soft)
        posted.filtered(lambda m: m.move_type == "in_invoice")._algharb_create_assets()
        return posted

    def button_draft(self):
        assets = self.sudo().algharb_asset_ids
        if any(a.state != "running" or a.line_ids.filtered("move_id") for a in assets):
            raise UserError(self.env._(
                "The fixed assets of this bill already have depreciation booked or were disposed: "
                "the bill can no longer be reset to draft."))
        assets.unlink()  # created again from the lines when the bill is posted
        return super().button_draft()

    def _algharb_create_assets(self):
        Asset = self.env["algharb.asset"].sudo()  # billing users post bills; the register is for accountants.
        for move in self:
            known = set(Asset.search([("bill_line_id", "in", move.invoice_line_ids.ids)]).bill_line_id.ids)
            for line in move.invoice_line_ids:
                category = line.algharb_asset_category_id
                if not category or line.id in known or line.balance <= 0:
                    continue
                Asset.create({
                    "name": line.name or line.product_id.display_name or move.ref or move.name,
                    "company_id": move.company_id.id,
                    "category_id": category.id,
                    "partner_id": move.commercial_partner_id.id,
                    "acquisition_date": move.invoice_date or move.date,
                    "start_date": move.invoice_date or move.date,
                    "gross_value": line.balance,
                    "method": "linear",
                    "years": category.years,
                    "bill_id": move.id,
                    "bill_line_id": line.id,
                })
