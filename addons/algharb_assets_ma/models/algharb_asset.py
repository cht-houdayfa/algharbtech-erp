from collections import defaultdict

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.depreciation import DepreciationError, coefficient, non_deductible, schedule

# Default categories on the PCGM accounts: key, asset account, depreciation account, expense account,
# useful life (years), declining balance allowed, passenger car. Names in en/fr/ar.
DEFAULT_CATEGORIES = [
    ("software", "2285", "2828", "61928", 5, False, False,
     ("Software and other intangibles", "Logiciels et autres immobilisations incorporelles", "البرمجيات والأصول المعنوية الأخرى")),
    ("buildings", "23214", "28321", "61932", 20, False, False,
     ("Buildings", "Bâtiments", "المباني")),
    ("fittings", "2327", "28327", "61932", 10, False, False,
     ("Fittings and improvements", "Agencements et aménagements", "التهيئة والتجهيزات")),
    ("installations", "2331", "28331", "61933", 10, True, False,
     ("Technical installations", "Installations techniques", "المنشآت التقنية")),
    ("equipment", "23321", "28332", "61933", 10, True, False,
     ("Equipment and tools", "Matériel et outillage", "المعدات والأدوات")),
    ("vehicles", "2340", "2834", "61934", 5, True, False,
     ("Utility vehicles", "Véhicules utilitaires", "المركبات النفعية")),
    ("cars", "2340", "2834", "61934", 5, False, True,
     ("Passenger cars", "Voitures de tourisme", "السيارات السياحية")),
    ("furniture", "2351", "28351", "61935", 10, True, False,
     ("Office furniture", "Mobilier de bureau", "أثاث المكتب")),
    ("office_equipment", "2352", "28352", "61935", 5, True, False,
     ("Office equipment", "Matériel de bureau", "معدات المكتب")),
    ("computers", "2355", "28355", "61935", 5, True, False,
     ("Computer equipment", "Matériel informatique", "المعدات المعلوماتية")),
]


def _account(env, company, code):
    """The company's account whose code starts with a PCGM code (l10n_ma pads codes to 6 digits)."""
    Account = env["account.account"].sudo().with_company(company)
    return Account.search([*Account._check_company_domain(company), ("code", "=like", f"{code}%")],
                          order="code", limit=1)


class AlgharbAssetCategory(models.Model):
    _name = "algharb.asset.category"
    _description = "Fixed Asset Category"
    _order = "sequence, id"

    name = fields.Char(required=True, translate=True)
    key = fields.Char(help="Technical key of a default category.")
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    account_asset_id = fields.Many2one("account.account", string="Asset account", required=True,
                                       check_company=True)
    account_depreciation_id = fields.Many2one("account.account", string="Depreciation account", required=True,
                                              check_company=True)
    account_expense_id = fields.Many2one("account.account", string="Depreciation expense account", required=True,
                                         check_company=True)
    years = fields.Integer(string="Useful life (years)", required=True, default=5)
    degressive_allowed = fields.Boolean(string="Declining balance allowed")
    passenger_car = fields.Boolean(help="Depreciation above the company's cap is not deductible.")

    _key_company_unique = models.Constraint("unique(key, company_id)", "A default category exists once per company.")

    @api.model
    def _algharb_ensure_defaults(self, company):
        existing = set(self.sudo().with_context(active_test=False).search(
            [("company_id", "=", company.id)]).mapped("key"))
        langs = {code for code, _name in self.env["res.lang"].get_installed()}
        for index, (key, asset, depreciation, expense, years, degressive, car, names) in enumerate(DEFAULT_CATEGORIES):
            if key in existing:
                continue
            accounts = [_account(self.env, company, code) for code in (asset, depreciation, expense)]
            if not all(accounts):
                continue
            category = self.sudo().create({
                "name": names[0], "key": key, "sequence": (index + 1) * 10, "company_id": company.id,
                "account_asset_id": accounts[0].id, "account_depreciation_id": accounts[1].id,
                "account_expense_id": accounts[2].id, "years": years,
                "degressive_allowed": degressive, "passenger_car": car,
            })
            translations = {"en_US": names[0]}
            for lang in langs:
                if lang.startswith("fr"):
                    translations[lang] = names[1]
                elif lang.startswith("ar"):
                    translations[lang] = names[2]
            category.update_field_translations("name", translations)


class AlgharbAsset(models.Model):
    _name = "algharb.asset"
    _description = "Fixed Asset"
    _inherit = ["mail.thread"]
    _order = "acquisition_date desc, id desc"
    _check_company_auto = True

    name = fields.Char(required=True, tracking=True)
    code = fields.Char(readonly=True, copy=False, index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, readonly=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    category_id = fields.Many2one("algharb.asset.category", required=True, check_company=True, tracking=True)
    partner_id = fields.Many2one("res.partner", string="Supplier")
    acquisition_date = fields.Date(required=True)
    start_date = fields.Date(string="Depreciation start", required=True,
                             help="Depreciation runs from the first day of this month.")
    gross_value = fields.Monetary(string="Value", required=True, tracking=True)
    method = fields.Selection([("linear", "Straight-line"), ("degressive", "Declining balance")],
                              required=True, default="linear", tracking=True)
    years = fields.Integer(string="Useful life (years)", required=True, tracking=True)
    opening_date = fields.Date(help="Asset brought over from earlier books: depreciation already booked up to this date.")
    opening_depreciation = fields.Monetary(string="Depreciation already booked")
    bill_id = fields.Many2one("account.move", string="Vendor bill", readonly=True, check_company=True, index="btree_not_null")
    bill_line_id = fields.Many2one("account.move.line", readonly=True, index="btree_not_null")
    state = fields.Selection([("running", "Running"), ("closed", "Fully depreciated"), ("disposed", "Disposed")],
                             default="running", required=True, readonly=True, tracking=True)
    line_ids = fields.One2many("algharb.asset.line", "asset_id", string="Depreciation board")
    disposal_date = fields.Date(readonly=True)
    disposal_price = fields.Monetary(readonly=True)
    disposal_move_id = fields.Many2one("account.move", readonly=True, check_company=True)
    depreciated = fields.Monetary(compute="_compute_values", string="Depreciation booked")
    net_value = fields.Monetary(compute="_compute_values", string="Net book value")

    @api.depends("gross_value", "opening_depreciation", "line_ids.amount", "line_ids.move_id")
    def _compute_values(self):
        for asset in self:
            booked = sum(asset.line_ids.filtered("move_id").mapped("amount"))
            asset.depreciated = asset.opening_depreciation + booked
            asset.net_value = asset.gross_value - asset.depreciated

    # -- schedule -------------------------------------------------------------------------------------
    def _algharb_fy_end(self):
        company = self.company_id
        return int(company.fiscalyear_last_month), company.fiscalyear_last_day

    def _algharb_periods(self, until=None):
        self.ensure_one()
        opening = (self.opening_date, self.opening_depreciation) if self.opening_date else None
        try:
            return schedule(self.gross_value, self.start_date, self.years, self.method,
                            fy_end=self._algharb_fy_end(), opening=opening, until=until)
        except DepreciationError as e:
            raise UserError(self._algharb_engine_message(str(e))) from e

    def _algharb_engine_message(self, message):
        _ = self.env._
        return {
            "The value must be greater than zero.": _("The value must be greater than zero."),
            "The useful life must be a whole number of years from 1 to 100.":
                _("The useful life must be a whole number of years from 1 to 100."),
            "Declining balance needs a useful life of 3 years or more.":
                _("Declining balance needs a useful life of 3 years or more."),
            "Unknown depreciation method.": _("Unknown depreciation method."),
            "The depreciation already booked must be between zero and the value.":
                _("The depreciation already booked must be between zero and the value."),
            "The opening date cannot be before the start of depreciation.":
                _("The opening date cannot be before the start of depreciation."),
            "The disposal date cannot be before the start of depreciation.":
                _("The disposal date cannot be before the start of depreciation."),
        }.get(message, message)

    def _algharb_compute_board(self, until=None):
        """(Re)build the lines not booked yet, after the last booked one."""
        for asset in self:
            asset.line_ids.filtered(lambda l: not l.move_id).unlink()
            booked = asset.line_ids.sorted("date")
            last = booked[-1:].date
            if booked:
                # Continue from the booked lines: same schedule, minus the periods already booked.
                periods = [p for p in asset._algharb_periods(until) if p.date > last]
            else:
                periods = asset._algharb_periods(until)
            cap = asset.company_id.algharb_car_cap if asset.category_id.passenger_car else 0
            asset.line_ids = [fields.Command.create({
                "date": p.date, "months": p.months, "amount": float(p.amount),
                "cumulative": float(p.cumulative), "net_value": float(p.net),
                "non_deductible": float(non_deductible(p.amount, asset.gross_value, cap)),
            }) for p in periods]

    @api.constrains("method", "years", "category_id")
    def _check_method(self):
        for asset in self:
            if asset.method == "degressive" and (not asset.category_id.degressive_allowed or coefficient(asset.years) is None):
                raise UserError(self.env._(
                    "Declining balance is only for equipment with a useful life of 3 years or more "
                    "(not buildings or passenger cars)."))

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get("code"):
                vals["code"] = self.env["ir.sequence"].sudo().next_by_code("algharb.asset") or "/"
        assets = super().create(vals_list)
        assets._algharb_compute_board()
        return assets

    def write(self, vals):
        schedule_fields = {"gross_value", "start_date", "method", "years", "opening_date", "opening_depreciation",
                           "category_id"}
        if schedule_fields & set(vals) and any(a.line_ids.filtered("move_id") or a.state != "running" for a in self):
            raise UserError(self.env._("Depreciation is already booked for this asset: its schedule can no longer change."))
        result = super().write(vals)
        if schedule_fields & set(vals):
            self._algharb_compute_board()
        return result

    def unlink(self):
        if any(a.line_ids.filtered("move_id") or a.disposal_move_id for a in self):
            raise UserError(self.env._("An asset with booked depreciation cannot be deleted."))
        return super().unlink()

    # -- booking ---------------------------------------------------------------------------------------
    def _algharb_journal(self):
        company = self.company_id[:1] or self.env.company
        return self.env["account.journal"].search([
            *self.env["account.journal"]._check_company_domain(company), ("type", "=", "general"),
        ], limit=1)

    @api.model
    def _algharb_book_lines(self, lines):
        """One posted entry per date and company: expense 619 / depreciation 28, a pair of lines per asset."""
        groups = defaultdict(lambda: self.env["algharb.asset.line"])
        for line in lines.filtered(lambda l: not l.move_id and l.amount):
            groups[(line.company_id, line.date)] |= line
        moves = self.env["account.move"]
        for (company, when), group in sorted(groups.items(), key=lambda kv: kv[0][1]):
            journal = group.asset_id[:1]._algharb_journal()
            if not journal:
                raise UserError(self.env._("No miscellaneous journal to book the depreciation."))
            move_lines = []
            for line in group:
                asset, label = line.asset_id, f"{line.asset_id.code} {line.asset_id.name}"
                move_lines += [
                    fields.Command.create({"name": label, "account_id": asset.category_id.account_expense_id.id,
                                           "debit": line.amount, "credit": 0}),
                    fields.Command.create({"name": label, "account_id": asset.category_id.account_depreciation_id.id,
                                           "debit": 0, "credit": line.amount}),
                ]
            move = self.env["account.move"].create({
                "move_type": "entry", "company_id": company.id, "journal_id": journal.id, "date": when,
                "ref": self.env._("Depreciation %(date)s", date=fields.Date.to_string(when)),
                "line_ids": move_lines,
            })
            move.action_post()
            group.move_id = move
            moves |= move
        for asset in lines.asset_id:
            if asset.state == "running" and asset.line_ids and all(asset.line_ids.mapped("move_id")) \
                    and asset.net_value <= 0.005:
                asset.state = "closed"
        return moves

    def _algharb_dispose(self, when, price=0.0):
        self.ensure_one()
        if self.state == "disposed":
            raise UserError(self.env._("This asset was already disposed."))
        if when < self.start_date:
            raise UserError(self.env._("The disposal date cannot be before the start of depreciation."))
        if any(l.date > when for l in self.line_ids.filtered("move_id")):
            raise UserError(self.env._("Depreciation is already booked after this date: reverse it first."))
        if price < 0:
            raise UserError(self.env._("Amounts must be positive numbers."))
        if self.state == "running":
            self._algharb_compute_board(until=when)
            self._algharb_book_lines(self.line_ids.filtered(lambda l: not l.move_id))
        category, company = self.category_id, self.company_id
        intangible = category.account_asset_id.code.startswith("22")
        nbv_account = _account(self.env, company, "6512" if intangible else "6513")
        proceeds_account = _account(self.env, company, "7512" if intangible else "7513")
        receivable_account = _account(self.env, company, "3481")
        if not (nbv_account and (not price or (proceeds_account and receivable_account))):
            raise UserError(self.env._("The disposal accounts (651, 751, 3481) are missing from the chart of accounts."))
        depreciated = round(self.depreciated, 2)
        net = round(self.gross_value - depreciated, 2)
        label = self.env._("Disposal %(code)s %(name)s", code=self.code, name=self.name)
        lines = [fields.Command.create({"name": label, "account_id": category.account_asset_id.id,
                                        "debit": 0, "credit": self.gross_value})]
        if depreciated:
            lines.append(fields.Command.create({"name": label, "account_id": category.account_depreciation_id.id,
                                                "debit": depreciated, "credit": 0}))
        if net:
            lines.append(fields.Command.create({"name": label, "account_id": nbv_account.id, "debit": net, "credit": 0}))
        if price:
            lines += [
                fields.Command.create({"name": label, "account_id": receivable_account.id, "debit": price, "credit": 0}),
                fields.Command.create({"name": label, "account_id": proceeds_account.id, "debit": 0, "credit": price}),
            ]
        move = self.env["account.move"].create({
            "move_type": "entry", "company_id": company.id, "journal_id": self._algharb_journal().id,
            "date": when, "ref": label, "line_ids": lines,
        })
        move.action_post()
        self.line_ids.filtered(lambda l: not l.move_id).unlink()
        self.write({"state": "disposed", "disposal_date": when, "disposal_price": price, "disposal_move_id": move.id})
        return move


class AlgharbAssetLine(models.Model):
    _name = "algharb.asset.line"
    _description = "Depreciation Line"
    _order = "date, id"

    asset_id = fields.Many2one("algharb.asset", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="asset_id.company_id", store=True)
    currency_id = fields.Many2one(related="asset_id.currency_id")
    date = fields.Date(required=True)
    months = fields.Integer()
    amount = fields.Monetary(string="Depreciation")
    cumulative = fields.Monetary(string="Cumulative depreciation")
    net_value = fields.Monetary(string="Net book value")
    non_deductible = fields.Monetary(help="Passenger cars: depreciation above the deductible cap.")
    move_id = fields.Many2one("account.move", string="Entry", readonly=True, index="btree_not_null")
