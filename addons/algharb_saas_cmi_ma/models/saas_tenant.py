import logging
import re
from markupsafe import Markup, escape

from odoo import api, fields, models
from odoo.tools import consteq

from odoo.addons.algharb_saas_ma.models.saas_tenant import GRACE_PARAM, SignupError

_logger = logging.getLogger(__name__)
LANGS = {"ar_001": "ar", "fr_FR": "fr", "en_US": "en"}


class SaasTenant(models.Model):
    _inherit = "algharb.saas.tenant"

    # ------------------------------------------------------------------ public payment page
    @api.model
    def _algharb_invoice_by_token(self, invoice_id, token):
        move = self.env["account.move"].sudo().browse(int(invoice_id or 0)).exists()
        if not (move and move.algharb_tenant_id and move.state == "posted" and move.move_type == "out_invoice"
                and move.access_token and token and consteq(str(token), move.access_token)):
            raise SignupError("not_found")
        return move

    @api.model
    def algharb_invoice_lookup(self, invoice_id, token):
        """The invoice behind a payment link, for the public payment page."""
        self._check_signup_access()
        return self._algharb_invoice_by_token(invoice_id, token)._algharb_public_summary()

    @api.model
    def algharb_card_payment(self, invoice_id, token, lang, ok_url, fail_url):
        """Starts a card payment of the invoice at CMI; returns the gateway address and the signed form."""
        self._check_signup_access()
        move = self._algharb_invoice_by_token(invoice_id, token)
        Tx = self.env["algharb.cmi.transaction"].sudo()
        if not Tx._cmi_ready():
            raise SignupError("card_unavailable")
        if move.payment_state in ("paid", "in_payment") or move.currency_id.is_zero(move.amount_residual):
            raise SignupError("already_paid")
        public = Tx._cmi_config()["public_url"]
        for url in (ok_url, fail_url):
            if not re.match(r"^https?://[^\s]+$", url or "") or (public and not self._same_site(url, public)):
                raise SignupError("bad_return")
        return Tx._start(move, lang, ok_url, fail_url)

    @staticmethod
    def _same_site(url, public):
        """The return address is the public site or one of the companies' sub-domains."""
        host = re.sub(r"^https?://", "", public).split("/")[0]
        target = re.sub(r"^https?://", "", url).split("/")[0]
        return target == host or target.endswith("." + host)

    # ------------------------------------------------------------------ inside the company's ERP
    @api.model
    def algharb_tenant_invoices(self, slug):
        """A company's subscription invoices, for its 'Subscription' page (the frontend checks the
        caller is that company's administrator)."""
        self._check_signup_access()
        tenant = self.sudo().search([("slug", "=", slug)], limit=1)
        if not tenant:
            raise SignupError("not_found")
        lang = LANGS.get(tenant.lang, "fr")
        moves = tenant.invoice_ids.filtered(lambda m: m.state == "posted" and m.move_type == "out_invoice")
        return {
            "plan": tenant.plan_id.with_context(lang=tenant.lang).name,
            "price": tenant.plan_id.price,
            "addons": [{"name": a.name, "price": a.price, "perEmployee": a.per_employee}
                       for a in tenant.addon_ids.with_context(lang=tenant.lang)],
            "nextInvoice": tenant.next_invoice_date and tenant.next_invoice_date.isoformat(),
            "invoices": [{
                **{k: v for k, v in move._algharb_public_summary().items() if k in ("id", "number", "date", "due", "total", "residual", "paid")},
                "payPath": move._algharb_pay_path(lang).split("/", 2)[2],  # "pay/12?token=..."
            } for move in moves.sorted(lambda m: (m.invoice_date or fields.Date.today(), m.id), reverse=True)],
        }

    @api.model
    def algharb_send_pay_link(self, slug):
        """Emails the payment link of the oldest unpaid invoice to the company's billing address.
        Called from a suspended company's sign-in page: says only whether a mail left, and where."""
        self._check_signup_access()
        tenant = self.sudo().search([("slug", "=", slug)], limit=1)
        move = tenant.invoice_ids.filtered(
            lambda m: m.state == "posted" and m.payment_state in ("not_paid", "partial")).sorted("invoice_date_due")[:1]
        if not (tenant and move and tenant.email):
            return {"sent": False, "email": ""}
        tenant._algharb_mail_invoice(move)
        name, _, domain = tenant.email.partition("@")
        return {"sent": True, "email": f"{name[:1]}***@{domain}"}

    # ------------------------------------------------------------------ mails and payments
    def _create_invoice(self, period_start):
        invoice = super()._create_invoice(period_start)
        self._algharb_mail_invoice(invoice)
        return invoice

    def _algharb_mail_invoice(self, move):
        """The invoice's payment link, in the company's language (bank transfer or card)."""
        self.ensure_one()
        config = self.env["algharb.cmi.transaction"]._cmi_config()
        if not (self.email and config["public_url"]):
            return
        self = self.with_context(lang=self.lang or "fr_FR")
        link = config["public_url"] + move._algharb_pay_path(LANGS.get(self.lang, "fr"))
        _ = self.env._
        amount = f"{move.amount_residual:,.2f} {move.currency_id.name}".replace(",", " ")
        body = Markup(
            "<p>{greeting}</p><p>{text}</p><p><a href=\"{link}\">{button}</a></p><p>{due}</p>"
        ).format(
            greeting=_("Hello %s,", self.contact_name or self.name),
            text=_("Your Algharb ERP invoice %(number)s of %(amount)s is available.", number=move.name, amount=amount),
            link=escape(link),
            button=_("View and pay the invoice (card or bank transfer)"),
            due=_("Due date: %s", move.invoice_date_due and move.invoice_date_due.strftime("%d/%m/%Y") or ""),
        )
        self.env["mail.mail"].sudo().create({
            "subject": _("Algharb ERP invoice %s", move.name),
            "email_to": self.email,
            "email_from": self.env.company.email_formatted or self.env.company.email or False,
            "body_html": body,
            "auto_delete": False,
        })

    def _algharb_after_payment(self):
        """A company suspended for non-payment gets its access back as soon as nothing is overdue."""
        grace = int(self.env["ir.config_parameter"].sudo().get_param(GRACE_PARAM, 15))
        today = fields.Date.context_today(self)
        for tenant in self.filtered(lambda t: t.state == "suspended" and t.suspension == "unpaid"):
            if not tenant._overdue_invoices(today, grace):
                tenant.action_reactivate()
