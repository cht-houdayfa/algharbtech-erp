import json
import logging
from datetime import datetime, timedelta

import pytz
import requests

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.bam import COMMON, KeyRefused, DEFAULT_URL, KEY_HEADER, RateError, change_pct, check_rate, expected_day, mad_per_unit, \
    odoo_rate, parse_rates, rate_date

_logger = logging.getLogger(__name__)

PARAM_KEY = "algharb_bam.api_key"
PARAM_URL = "algharb_bam.url"
PARAM_STATUS = "algharb_bam.last_status"
HISTORY = 30
TIMEOUT = 20


def _iso(value):
    return fields.Date.to_string(value) if value else False


class ResCurrency(models.Model):
    """Exchange rates for the Algharb frontend: Bank Al-Maghrib's reference rate of the dirham, fetched every day
    or typed by hand. Everyone with Invoicing reads them; accounting administrators change them."""

    _inherit = "res.currency"

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_check_manager(self):
        if not self.env.user.has_group("account.group_account_manager"):
            raise AccessError(self.env._("Only accounting administrators can change exchange rates."))

    @api.model
    def _algharb_company(self):
        company = self.env.company
        if company.currency_id.name != "MAD":
            raise UserError(self.env._("Exchange rates from Bank Al-Maghrib need a company that keeps its books in dirhams."))
        return company

    @api.model
    def _algharb_rates(self, currency, company, limit=2):
        return self.env["res.currency.rate"].search([
            ("currency_id", "=", currency.id), ("company_id", "in", (False, company.root_id.id)),
        ], order="name desc, company_id", limit=limit)

    @api.model
    def _algharb_row(self, currency, company):
        rates = self._algharb_rates(currency, company)
        last, previous = (rates[0] if rates else None), (rates[1] if len(rates) > 1 else None)
        rate = float(mad_per_unit(last.rate)) if last and last.rate else None
        before = float(mad_per_unit(previous.rate)) if previous and previous.rate else None
        return {
            "code": currency.name, "name": currency.full_name or currency.name, "symbol": currency.symbol or currency.name,
            "active": currency.active, "rate": rate, "date": _iso(last.name) if last else False,
            "source": (last.algharb_source or "other") if last else False, "previous": before,
            "change": change_pct(before, rate) if rate and before else None,
        }

    @api.model
    def _algharb_local_now(self):
        return datetime.now(pytz.timezone("Africa/Casablanca")).replace(tzinfo=None)

    @api.model
    def _algharb_status(self):
        try:
            return json.loads(self.env["ir.config_parameter"].sudo().get_param(PARAM_STATUS) or "{}")
        except ValueError:
            return {}

    @api.model
    def _algharb_set_rate(self, currency, company, day, value, source):
        Rate = self.env["res.currency.rate"]
        existing = Rate.search([("currency_id", "=", currency.id), ("company_id", "=", company.root_id.id), ("name", "=", day)])
        vals = {"rate": odoo_rate(value), "algharb_source": source}
        if existing:
            existing.write(vals)
            return existing
        return Rate.create({**vals, "currency_id": currency.id, "company_id": company.root_id.id, "name": day})

    # ------------------------------------------------------------------ API
    @api.model
    def algharb_fx_overview(self):
        company = self._algharb_company()
        active = self.search([("id", "!=", company.currency_id.id)], order="name")
        rows = [self._algharb_row(c, company) for c in active]
        rows.sort(key=lambda r: (r["code"] not in COMMON, COMMON.index(r["code"]) if r["code"] in COMMON else 0, r["code"]))
        inactive = self.with_context(active_test=False).search([("active", "=", False), ("name", "in", COMMON)])
        params = self.env["ir.config_parameter"].sudo()
        today = fields.Date.context_today(self)
        expected = expected_day(self._algharb_local_now())
        return {
            "company_currency": company.currency_id.name, "currencies": rows,
            "available": sorted(({"code": c.name, "name": c.full_name or c.name} for c in inactive),
                                key=lambda c: COMMON.index(c["code"])),
            "today": _iso(today), "expected_date": _iso(expected),
            "stale": [r["code"] for r in rows if not r["date"] or r["date"] < _iso(expected)],
            "api_configured": bool(params.get_param(PARAM_KEY)), "last_fetch": self._algharb_status(),
            "can_manage": self.env.user.has_group("account.group_account_manager"),
        }

    @api.model
    def algharb_fx_history(self, code, limit=HISTORY):
        company = self._algharb_company()
        currency = self.with_context(active_test=False).search([("name", "=", str(code or "").upper())], limit=1)
        if not currency or currency == company.currency_id:
            raise UserError(self.env._("Unknown currency."))
        rates = self._algharb_rates(currency, company, limit=min(int(limit or HISTORY), 366))
        return {**self._algharb_row(currency, company), "history": [{
            "date": _iso(r.name), "rate": float(mad_per_unit(r.rate)), "source": r.algharb_source or "other",
        } for r in rates if r.rate]}

    @api.model
    def algharb_fx_set_rate(self, code, day, rate):
        """Rate typed by hand, in dirhams for one unit, for a day (today when empty)."""
        self._algharb_check_manager()
        company = self._algharb_company()
        currency = self.search([("name", "=", str(code or "").upper())], limit=1)
        if not currency or currency == company.currency_id:
            raise UserError(self.env._("Activate this currency first."))
        try:
            value = check_rate(rate)
        except RateError:
            raise UserError(self.env._("Enter a rate in dirhams between 0.0001 and 100,000.")) from None
        today = fields.Date.context_today(self)
        day = fields.Date.to_date(day) if day else today
        if day > today:
            raise UserError(self.env._("A rate cannot be dated in the future."))
        self._algharb_set_rate(currency, company, day, value, "manual")
        return self._algharb_row(currency, company)

    @api.model
    def algharb_fx_activate(self, code, active=True):
        self._algharb_check_manager()
        company = self._algharb_company()
        currency = self.with_context(active_test=False).search([("name", "=", str(code or "").upper())], limit=1)
        if not currency or currency == company.currency_id:
            raise UserError(self.env._("Unknown currency."))
        if not active and self.env["account.move"].search_count([
            ("currency_id", "=", currency.id), ("company_id", "=", company.id), ("state", "!=", "cancel"),
            ("payment_state", "not in", ("paid", "reversed", "in_payment")),
        ], limit=1):
            raise UserError(self.env._("Open invoices are in this currency: it stays active until they are paid."))
        currency.active = bool(active)
        return True

    @api.model
    def algharb_fx_settings(self, api_key=None, url=None):
        """Bank Al-Maghrib subscription key (never read back) and, if the bank changes it, the endpoint."""
        self._algharb_check_manager()
        params = self.env["ir.config_parameter"].sudo()
        if api_key is not None:
            params.set_param(PARAM_KEY, str(api_key).strip() or False)
        if url is not None:
            url = str(url).strip()
            if url and not url.startswith("https://"):
                raise UserError(self.env._("The address must start with https://."))
            params.set_param(PARAM_URL, url or False)
        return {"api_configured": bool(params.get_param(PARAM_KEY)), "url": params.get_param(PARAM_URL) or DEFAULT_URL}

    @api.model
    def algharb_fx_fetch(self):
        """Fetches today's Bank Al-Maghrib rates now, for every active currency."""
        self._algharb_check_manager()
        return self._algharb_fetch(self._algharb_company())

    # ------------------------------------------------------------------ fetching
    @api.model
    def _algharb_download(self, key, url):
        response = requests.get(url, headers={KEY_HEADER: key, "Accept": "application/json"}, timeout=TIMEOUT)
        if response.status_code in (401, 403):
            raise KeyRefused(self.env._("Bank Al-Maghrib refused the subscription key."))
        response.raise_for_status()
        return response.json()

    @api.model
    def _algharb_fetch(self, company):
        params = self.env["ir.config_parameter"].sudo()
        key = params.get_param(PARAM_KEY)
        now = fields.Datetime.to_string(fields.Datetime.now())
        if not key:
            raise UserError(self.env._("Add the Bank Al-Maghrib subscription key first, or enter the rates by hand."))
        currencies = self.search([("id", "!=", company.currency_id.id)])
        try:
            payload = self._algharb_download(key, params.get_param(PARAM_URL) or DEFAULT_URL)
        except KeyRefused as e:
            status = {"at": now, "ok": False, "reason": "refused", "message": str(e)}
        except (requests.RequestException, ValueError) as e:
            _logger.warning("Bank Al-Maghrib rates: %s", e)
            status = {"at": now, "ok": False, "reason": "unreachable", "message": self.env._("Bank Al-Maghrib could not be reached. Try again later or enter the rates by hand.")}
        else:
            rates = parse_rates(payload, wanted=set(currencies.mapped("name")))
            day = min(rate_date(payload, fields.Date.context_today(self)), fields.Date.context_today(self))
            for currency in currencies.filtered(lambda c: c.name in rates):
                self.sudo()._algharb_set_rate(currency, company, day, rates[currency.name], "bam")
            missing = sorted(set(currencies.mapped("name")) - set(rates))
            status = {"at": now, "ok": True, "date": _iso(day), "updated": len(rates), "missing": missing}
        params.set_param(PARAM_STATUS, json.dumps(status))
        return status

    @api.model
    def _algharb_cron_fetch_rates(self):
        """Daily run, after the bank's publication: rates for every company keeping its books in dirhams."""
        if not self.env["ir.config_parameter"].sudo().get_param(PARAM_KEY):
            return
        local = self._algharb_local_now()
        if local.weekday() >= 5:
            return  # no publication on weekends: Friday's rate stays the latest
        for company in self.env["res.company"].sudo().search([("currency_id.name", "=", "MAD"), ("parent_id", "=", False)]):
            status = self.sudo().with_company(company)._algharb_fetch(company)
            _logger.info("Bank Al-Maghrib rates for %s: %s", company.name, status)
