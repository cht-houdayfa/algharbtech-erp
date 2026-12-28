import logging
import os
import shutil
from contextlib import closing
from datetime import timedelta

import odoo
from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.service import db as db_service
from odoo.tools import SQL

from ..lib.ma_saas import add_month, signup_errors

_logger = logging.getLogger(__name__)

TEMPLATE_PARAM = "algharb_saas.template_db"
TRIAL_PARAM = "algharb_saas.trial_days"
GRACE_PARAM = "algharb_saas.grace_days"
FRONTEND_KEY_PREFIX = "Algharb frontend"


class SignupError(UserError):
    """A signup refused for a reason the frontend shows in the user's language (the code is the message)."""


class SaasTenant(models.Model):
    _name = "algharb.saas.tenant"
    _description = "Subscribed company"
    _inherit = ["mail.thread"]
    _order = "id desc"

    name = fields.Char("Company", required=True, tracking=True)
    slug = fields.Char("Address", required=True, readonly=True, copy=False,
                       help="Database name and sub-domain of the company's ERP.")
    partner_id = fields.Many2one("res.partner", "Customer", required=True, readonly=True)
    plan_id = fields.Many2one("algharb.saas.plan", required=True, tracking=True)
    addon_ids = fields.Many2many("algharb.saas.addon", string="Options", tracking=True)
    state = fields.Selection([
        ("trial", "Trial"),
        ("active", "Active"),
        ("suspended", "Suspended"),
        ("cancelled", "Cancelled"),
    ], default="trial", required=True, tracking=True)
    suspension = fields.Selection([("unpaid", "Unpaid invoices"), ("manual", "Suspended by hand")], readonly=True)
    trial_end = fields.Date(required=True)
    next_invoice_date = fields.Date(tracking=True)
    contact_name = fields.Char()
    email = fields.Char(required=True)
    phone = fields.Char()
    lang = fields.Char(default="fr_FR")
    invoice_ids = fields.One2many("account.move", "algharb_tenant_id", "Invoices")
    currency_id = fields.Many2one(related="plan_id.currency_id")
    monthly_price = fields.Monetary(related="plan_id.price", currency_field="currency_id")

    _slug_unique = models.Constraint("UNIQUE(slug)", "This address is already taken.")

    # ------------------------------------------------------------------ signup
    @api.model
    def algharb_check_slug(self, slug):
        """Whether an address is free; the signup form asks while the user types."""
        from ..lib.ma_saas import slug_error
        self._check_signup_access()
        error = slug_error(slug)
        if not error and (self.sudo().search_count([("slug", "=", slug)]) or db_service.exp_db_exist(slug)):
            error = "slug_taken"
        return {"ok": not error, "error": error}

    @api.model
    def algharb_signup(self, company, ice, contact, email, password, slug, plan="", phone="", city="", lang="fr_FR"):
        """Creates the company's own database from the template, with its trial, and returns where to log in.

        Called by the public signup page through a technical user. The password only goes to the new
        database (the company's administrator); it is never stored here.
        """
        self._check_signup_access()
        values = {"company": company, "ice": ice, "contact": contact, "email": (email or "").strip().lower(),
                  "password": password, "slug": (slug or "").strip().lower()}
        errors = signup_errors(values)
        if errors:
            raise SignupError(errors[0])
        if not self.algharb_check_slug(values["slug"])["ok"]:
            raise SignupError("slug_taken")
        env = self.sudo().env
        Plan = env["algharb.saas.plan"]
        plan_rec = Plan.search([("code", "=", plan)], limit=1) or Plan.search([], limit=1)
        if not plan_rec:
            raise UserError(self.env._("No subscription plan is available."))
        lang = lang if lang in ("ar_001", "fr_FR", "en_US") else "fr_FR"
        partner = env["res.partner"].search([("ma_ice", "=", ice), ("is_company", "=", True)], limit=1)
        if not partner:
            partner = env["res.partner"].create({
                "name": company.strip()[:200], "is_company": True, "ma_ice": ice, "email": values["email"],
                "phone": (phone or "").strip()[:50] or False, "city": (city or "").strip()[:100] or False,
                "country_id": env.ref("base.ma").id, "lang": lang,
            })
        trial_days = int(env["ir.config_parameter"].get_param(TRIAL_PARAM, 14))
        today = fields.Date.context_today(self)
        tenant = env["algharb.saas.tenant"].create({
            "name": company.strip()[:200], "slug": values["slug"], "partner_id": partner.id, "plan_id": plan_rec.id,
            "trial_end": today + timedelta(days=trial_days), "contact_name": contact.strip()[:200],
            "email": values["email"], "phone": (phone or "").strip()[:50] or False, "lang": lang,
        })
        tenant._provision({
            "company": company.strip()[:200], "ice": ice, "contact": contact.strip()[:200], "email": values["email"],
            "password": password, "phone": (phone or "").strip()[:50], "city": (city or "").strip()[:100], "lang": lang,
        })
        return {"db": tenant.slug, "login": values["email"], "trialEnd": fields.Date.to_string(tenant.trial_end)}

    def _check_signup_access(self):
        if not (self.env.su or self.env.user.has_group("algharb_saas_ma.group_saas_signup")
                or self.env.user.has_group("algharb_saas_ma.group_saas_manager")):
            raise AccessError(self.env._("Only the signup service can create companies."))

    # ------------------------------------------------------------------ provisioning
    def _provision(self, data):
        """Copies the template database to the company's own, then sets its company and administrator.

        The copy runs outside this transaction: when setting it up fails, the new database is dropped
        and the error raised, so the signup transaction rolls back too.
        """
        self.ensure_one()
        template = self.env["ir.config_parameter"].sudo().get_param(TEMPLATE_PARAM, "algharb_template")
        if not db_service.exp_db_exist(template):
            raise UserError(self.env._("The template database %s is missing.", template))
        self._copy_database(template, self.slug)
        try:
            self._setup_database(data)
        except Exception:
            _logger.exception("Setting up database %s failed, dropping it", self.slug)
            self._drop_database(self.slug)
            raise
        _logger.info("Provisioned database %s for %s", self.slug, self.name)

    @staticmethod
    def _copy_database(template, name):
        # Same steps as Odoo's own database duplication, which is only exposed to the master password.
        odoo.sql_db.close_db(template)
        with closing(odoo.sql_db.db_connect("postgres").cursor()) as cr:
            cr._cnx.autocommit = True
            db_service._drop_conn(cr, template)
            cr.execute(SQL("CREATE DATABASE %s ENCODING 'unicode' TEMPLATE %s",
                           db_service.database_identifier(cr, name), db_service.database_identifier(cr, template)))
        source, target = odoo.tools.config.filestore(template), odoo.tools.config.filestore(name)
        if os.path.exists(source) and not os.path.exists(target):
            shutil.copytree(source, target)

    @staticmethod
    def _drop_database(name):
        odoo.modules.registry.Registry.delete(name)
        odoo.sql_db.close_db(name)
        with closing(odoo.sql_db.db_connect("postgres").cursor()) as cr:
            cr._cnx.autocommit = True
            db_service._drop_conn(cr, name)
            cr.execute(SQL("DROP DATABASE IF EXISTS %s", db_service.database_identifier(cr, name)))
        shutil.rmtree(odoo.tools.config.filestore(name), ignore_errors=True)

    def _tenant_env(self, cr):
        return api.Environment(cr, api.SUPERUSER_ID, {"active_test": False})

    def _setup_database(self, data):
        registry = odoo.modules.registry.Registry.new(self.slug)
        with registry.cursor() as cr:
            env = self._tenant_env(cr)
            env["ir.config_parameter"].init(force=True)  # a new database uuid and secret
            company = env.company
            company.write({"name": data["company"], "email": data["email"], "phone": data["phone"] or False,
                           "city": data["city"] or False, "country_id": env.ref("base.ma").id})
            company.partner_id.write({"ma_ice": data["ice"], "is_company": True})
            admin = env.ref("base.user_admin")
            admin.write({"login": data["email"], "password": data["password"], "name": data["contact"],
                         "email": data["email"], "lang": data["lang"]})
            admin.partner_id.write({"lang": data["lang"]})
            self._write_tenant_params(env)
        registry.signal_changes()

    def _write_tenant_params(self, env):
        params = env["ir.config_parameter"]
        params.set_param("algharb_saas.state", self.state)
        params.set_param("algharb_saas.max_users", str(self.plan_id.max_users))
        params.set_param("algharb_saas.trial_end", fields.Date.to_string(self.trial_end))
        params.set_param("algharb_saas.plan", self.plan_id.code)
        params.set_param("algharb_saas.addons", ",".join(sorted(self.addon_ids.mapped("code"))))

    def _sync_tenant(self):
        """Pushes the state and plan limits to each company's database; a suspension also ends open sessions."""
        for tenant in self:
            if not db_service.exp_db_exist(tenant.slug):
                _logger.warning("Database %s of tenant %s is missing", tenant.slug, tenant.id)
                continue
            registry = odoo.modules.registry.Registry(tenant.slug)
            with registry.cursor() as cr:
                env = self._tenant_env(cr)
                tenant._write_tenant_params(env)
                if tenant.state in ("suspended", "cancelled"):
                    env["res.users.apikeys"].search([("name", "=like", f"{FRONTEND_KEY_PREFIX}%")]).unlink()
            # Other Odoo workers cache the parameters: tell them the tenant's caches changed.
            registry.signal_changes()

    def write(self, vals):
        result = super().write(vals)
        if {"state", "plan_id", "trial_end", "addon_ids"} & set(vals) and not self.env.context.get("algharb_no_sync"):
            self._sync_tenant()
        return result

    # ------------------------------------------------------------------ billing
    def action_suspend(self, reason="manual"):
        self.write({"state": "suspended", "suspension": reason})

    def action_reactivate(self):
        self.write({"state": "active", "suspension": False})

    def _overdue_invoices(self, today, grace_days):
        limit = today - timedelta(days=grace_days)
        return self.invoice_ids.filtered(lambda m: m.state == "posted" and m.payment_state in ("not_paid", "partial")
                                         and m.invoice_date_due and m.invoice_date_due < limit)

    def _algharb_enrolled(self, addon):
        """How many employees the company has opened a per-employee option to, read in its own database."""
        self.ensure_one()
        if addon.code != "att_mobile" or not db_service.exp_db_exist(self.slug):
            return 0
        registry = odoo.modules.registry.Registry(self.slug)
        with registry.cursor() as cr:
            env = self._tenant_env(cr)
            if "algharb.attendance.mobile" not in env:
                return 0
            return env["algharb.attendance.mobile"].search_count([("active", "=", True)])

    def _create_invoice(self, period_start):
        self.ensure_one()
        company = self.env.company
        tax = company.algharb_ma_sale_taxes().get("20")
        if not tax:
            raise UserError(self.env._("The 20% sale VAT is missing: the control database needs the Moroccan chart."))
        period_end = add_month(period_start) - timedelta(days=1)
        lines = [(self.plan_id.product_id, self.plan_id.name, 1, self.plan_id.price)]
        for addon in self.addon_ids.filtered(lambda a: a.price):
            quantity = self._algharb_enrolled(addon) if addon.per_employee else 1
            if quantity:
                lines.append((addon.product_id, addon.name, quantity, addon.price))
        period = f"{self.slug} ({period_start:%d/%m/%Y} – {period_end:%d/%m/%Y})"
        invoice = self.env["account.move"].create({
            "move_type": "out_invoice",
            "partner_id": self.partner_id.id,
            "algharb_tenant_id": self.id,
            "invoice_date": period_start,
            "invoice_date_due": period_start + timedelta(days=15),
            "invoice_line_ids": [(0, 0, {
                "product_id": product.id,
                "name": f"{name} — {period}",
                "quantity": quantity,
                "price_unit": price,
                "tax_ids": [(6, 0, [tax])],
            }) for product, name, quantity, price in lines],
        })
        invoice.action_post()
        return invoice

    @api.model
    def _cron_billing(self, today=None):
        """Daily: trials end into subscriptions, months get invoiced, unpaid companies are suspended
        after the grace period and reactivated once they pay."""
        today = today or fields.Date.context_today(self)
        grace = int(self.env["ir.config_parameter"].sudo().get_param(GRACE_PARAM, 15))
        for tenant in self.search([("state", "=", "trial"), ("trial_end", "<", today)]):
            tenant.write({"state": "active", "next_invoice_date": tenant.trial_end + timedelta(days=1)})
        for tenant in self.search([("state", "in", ("active", "suspended")), ("next_invoice_date", "<=", today)]):
            while tenant.next_invoice_date and tenant.next_invoice_date <= today:
                tenant._create_invoice(tenant.next_invoice_date)
                tenant.with_context(algharb_no_sync=True).next_invoice_date = add_month(tenant.next_invoice_date)
        for tenant in self.search([("state", "=", "active")]):
            if tenant._overdue_invoices(today, grace):
                tenant.action_suspend("unpaid")
        # Only suspensions for non-payment lift themselves once the invoices are paid.
        for tenant in self.search([("state", "=", "suspended"), ("suspension", "=", "unpaid")]):
            if not tenant._overdue_invoices(today, grace):
                tenant.action_reactivate()
        return True
