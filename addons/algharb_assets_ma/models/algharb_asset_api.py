from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

MAX_ASSETS = 500


def _iso(value):
    return fields.Date.to_string(value) if value else False


class AlgharbAssetApi(models.Model):
    """JSON API of the fixed assets register for the Algharb frontend
    (accounting readers see, administrators add, book depreciation and dispose)."""

    _inherit = "algharb.asset"

    @api.model
    def _algharb_can_manage(self):
        return self.env.user.has_group("account.group_account_manager")

    @api.model
    def _algharb_check_manage(self):
        if not self._algharb_can_manage():
            raise AccessError(self.env._("Only accounting administrators can manage fixed assets."))

    @api.model
    def _algharb_amount(self, value, positive=False):
        try:
            amount = round(float(value or 0), 2)
        except (TypeError, ValueError):
            amount = -1
        if amount < 0 or (positive and amount <= 0):
            raise UserError(self.env._("Amounts must be positive numbers."))
        return amount

    @api.model
    def _algharb_date(self, value, required=True):
        if not value:
            if required:
                raise UserError(self.env._("Enter a valid date."))
            return False
        try:
            return fields.Date.to_date(value)
        except (TypeError, ValueError) as e:
            raise UserError(self.env._("Enter a valid date.")) from e

    @api.model
    def _algharb_closings(self):
        company = self.env.company
        current = company.compute_fiscalyear_dates(fields.Date.context_today(self))["date_to"]
        previous = company.compute_fiscalyear_dates(current)["date_from"] - timedelta(days=1)
        return [previous, current]

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "code": self.code, "name": self.name,
            "category": self.category_id.name, "category_id": self.category_id.id,
            "category_key": self.category_id.key or False,
            "acquisition_date": _iso(self.acquisition_date), "gross": self.gross_value,
            "depreciated": round(self.depreciated, 2), "net": round(self.net_value, 2), "state": self.state,
            "method": self.method, "years": self.years,
            "bill": self.bill_id and {"id": self.bill_id.id, "name": self.bill_id.name} or False,
        }

    @api.model
    def algharb_asset_categories(self):
        """Categories for the vendor bill form (billing users choose one on a fixed asset line)."""
        categories = self.env["algharb.asset.category"].search([("company_id", "=", self.env.company.id)])
        return [{
            "id": c.id, "key": c.key or False, "name": c.name, "years": c.years,
            "account_id": c.account_asset_id.id, "passenger_car": c.passenger_car,
            "degressive_allowed": c.degressive_allowed,
        } for c in categories]

    @api.model
    def algharb_assets_overview(self):
        company = self.env.company
        assets = self.search([("company_id", "=", company.id)], limit=MAX_ASSETS)
        running = assets.filtered(lambda a: a.state == "running")
        closings = []
        for closing in self._algharb_closings():
            year_from = company.compute_fiscalyear_dates(closing)["date_from"]
            pending = running.line_ids.filtered(lambda l, c=closing: not l.move_id and l.date <= c)
            year_lines = assets.line_ids.filtered(lambda l, c=closing, f=year_from: f <= l.date <= c)
            closings.append({
                "date": _iso(closing), "pending": round(sum(pending.mapped("amount")), 2),
                "pending_count": len(pending.asset_id),
                "year_depreciation": round(sum(year_lines.mapped("amount")), 2),
                "car_addback": round(sum(year_lines.mapped("non_deductible")), 2),
            })
        live = assets.filtered(lambda a: a.state != "disposed")
        return {
            "can_manage": self._algharb_can_manage(),
            "categories": self.algharb_asset_categories(),
            "assets": [a._algharb_row() for a in assets],
            "totals": {
                "gross": round(sum(live.mapped("gross_value")), 2),
                "depreciated": round(sum(live.mapped("depreciated")), 2),
                "net": round(sum(live.mapped("net_value")), 2),
            },
            "closings": closings, "car_cap": company.algharb_car_cap,
            "today": _iso(fields.Date.context_today(self)),
        }

    @api.model
    def algharb_asset_detail(self, asset_id):
        asset = self.browse(int(asset_id)).exists()
        if not asset or asset.company_id != self.env.company:
            raise UserError(self.env._("This fixed asset no longer exists."))
        row = asset._algharb_row()
        row.update({
            "start_date": _iso(asset.start_date), "partner": asset.partner_id.name or False,
            "opening_date": _iso(asset.opening_date), "opening_depreciation": asset.opening_depreciation,
            "passenger_car": asset.category_id.passenger_car, "car_cap": asset.company_id.algharb_car_cap,
            "degressive_allowed": asset.category_id.degressive_allowed,
            "editable": self._algharb_can_manage() and asset.state == "running"
            and not asset.line_ids.filtered("move_id"),
            "can_manage": self._algharb_can_manage(),
            "disposal": asset.state == "disposed" and {
                "date": _iso(asset.disposal_date), "price": asset.disposal_price,
                "move": asset.disposal_move_id and {"id": asset.disposal_move_id.id,
                                                    "name": asset.disposal_move_id.name},
            },
            "lines": [{
                "date": _iso(l.date), "months": l.months, "amount": l.amount, "cumulative": l.cumulative,
                "net": l.net_value, "non_deductible": l.non_deductible,
                "move": l.move_id and {"id": l.move_id.id, "name": l.move_id.name} or False,
            } for l in asset.line_ids.sorted("date")],
        })
        return row

    @api.model
    def _algharb_vals(self, values, creating):
        values = values or {}
        vals = {}
        if creating or "name" in values:
            name = (values.get("name") or "").strip()
            if not name:
                raise UserError(self.env._("Enter the name of the asset."))
            vals["name"] = name[:200]
        if creating or "category_id" in values:
            category = self.env["algharb.asset.category"].browse(int(values.get("category_id") or 0)).exists()
            if not category or category.company_id != self.env.company:
                raise UserError(self.env._("Choose a category."))
            vals["category_id"] = category.id
        if creating:
            vals["acquisition_date"] = self._algharb_date(values.get("acquisition_date"))
            vals["start_date"] = self._algharb_date(values.get("start_date"), required=False) or vals["acquisition_date"]
            vals["gross_value"] = self._algharb_amount(values.get("gross"), positive=True)
            vals["opening_date"] = self._algharb_date(values.get("opening_date"), required=False)
            vals["opening_depreciation"] = self._algharb_amount(values.get("opening_depreciation")) \
                if vals["opening_date"] else 0.0
        if creating or "method" in values:
            vals["method"] = values.get("method") or "linear"
            if vals["method"] not in ("linear", "degressive"):
                raise UserError(self.env._("Unknown depreciation method."))
        if creating or "years" in values:
            try:
                vals["years"] = int(values.get("years") or 0)
            except (TypeError, ValueError):
                vals["years"] = 0
            if not 1 <= vals["years"] <= 100:
                raise UserError(self.env._("The useful life must be a whole number of years from 1 to 100."))
        return vals

    @api.model
    def algharb_asset_create(self, values):
        """An asset brought over from earlier books (bought ones come from vendor bills)."""
        self._algharb_check_manage()
        return self.create(self._algharb_vals(values, creating=True)).id

    @api.model
    def algharb_asset_update(self, asset_id, values):
        self._algharb_check_manage()
        asset = self.browse(int(asset_id)).exists()
        if not asset or asset.company_id != self.env.company:
            raise UserError(self.env._("This fixed asset no longer exists."))
        asset.write(self._algharb_vals(values, creating=False))
        return asset.id

    @api.model
    def algharb_asset_book(self, date_to):
        """Books the depreciation of every running asset up to a date (usually the fiscal year end)."""
        self._algharb_check_manage()
        date_to = self._algharb_date(date_to)
        lines = self.env["algharb.asset.line"].search([
            ("company_id", "=", self.env.company.id), ("move_id", "=", False), ("date", "<=", date_to),
            ("asset_id.state", "=", "running"),
        ])
        if not lines:
            raise UserError(self.env._("No depreciation left to book up to this date."))
        moves = self._algharb_book_lines(lines)
        return {"entries": [{"id": m.id, "name": m.name} for m in moves],
                "amount": round(sum(lines.mapped("amount")), 2)}

    @api.model
    def algharb_asset_dispose(self, asset_id, date, price=0):
        """Sale or scrapping: depreciation up to the date, then the asset leaves the books."""
        self._algharb_check_manage()
        asset = self.browse(int(asset_id)).exists()
        if not asset or asset.company_id != self.env.company:
            raise UserError(self.env._("This fixed asset no longer exists."))
        move = asset._algharb_dispose(self._algharb_date(date), self._algharb_amount(price))
        return {"id": move.id, "name": move.name}
