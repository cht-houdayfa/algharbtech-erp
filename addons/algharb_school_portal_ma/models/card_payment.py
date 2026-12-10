import logging
import time

from odoo import api, fields, models
from odoo.tools import SQL

from odoo.addons.algharb_cmi_ma.lib import ma_cmi

_logger = logging.getLogger(__name__)


class AlgharbSchoolCardPayment(models.Model):
    """A family's card payment of a school invoice on CMI's hosted page (the school's merchant account)."""
    _name = "algharb.school.card.payment"
    _description = "School Fee Card Payment (CMI)"
    _order = "id desc"

    name = fields.Char("Order Reference", required=True, readonly=True, copy=False)
    move_id = fields.Many2one("account.move", "Invoice", required=True, readonly=True, ondelete="restrict", index=True)
    partner_id = fields.Many2one(related="move_id.partner_id", store=True, string="Family")
    company_id = fields.Many2one(related="move_id.company_id", store=True)
    currency_id = fields.Many2one(related="move_id.currency_id")
    amount = fields.Monetary(required=True, readonly=True)
    state = fields.Selection([
        ("pending", "Waiting for CMI"),
        ("done", "Paid"),
        ("declined", "Declined"),
        ("failed", "Not Recorded"),
    ], default="pending", required=True, readonly=True)
    cmi_trans_id = fields.Char("CMI Transaction", readonly=True)
    cmi_code = fields.Char("Return Code", readonly=True)
    cmi_error = fields.Char("Message", readonly=True)
    card_pan = fields.Char("Card", readonly=True)
    payment_id = fields.Many2one("account.payment", readonly=True)

    _name_unique = models.Constraint("UNIQUE(name)", "The order reference must be unique.")

    # ------------------------------------------------------------------ settings
    @api.model
    def _cmi_config(self, company):
        company = company.sudo()
        # A system parameter can point the test platform elsewhere (a local CMI simulator in development).
        test = self.env["ir.config_parameter"].sudo().get_param("algharb_school_cmi.test_gateway_url") or ma_cmi.TEST_GATEWAY
        return {
            "client_id": (company.algharb_school_cmi_client_id or "").strip(),
            "store_key": (company.algharb_school_cmi_store_key or "").strip(),
            "gateway": ma_cmi.LIVE_GATEWAY if company.algharb_school_cmi_live else test,
        }

    @api.model
    def _cmi_ready(self, company):
        config = self._cmi_config(company)
        return bool(config["client_id"] and config["store_key"])

    def _journal(self):
        company = self.move_id.company_id
        Journal = self.env["account.journal"].sudo()
        return Journal.search([("code", "=", "CMI"), ("company_id", "=", company.id)], limit=1) \
            or Journal.search([("type", "=", "bank"), ("company_id", "=", company.id)], limit=1)

    # ------------------------------------------------------------------ start
    @api.model
    def _start(self, move, lang, ok_url, fail_url, callback_url):
        """A new order at CMI for what is left to pay on the invoice; returns the signed form to post."""
        config = self._cmi_config(move.company_id)
        amount = move.amount_residual
        oid = f"SCH{move.id}-{int(time.time() * 1000):x}"
        self.sudo().create({"name": oid, "move_id": move.id, "amount": amount})
        partner = move.partner_id
        form = ma_cmi.request_fields(
            client_id=config["client_id"], store_key=config["store_key"], oid=oid, amount=amount,
            ok_url=ok_url, fail_url=fail_url, callback_url=callback_url, shop_url=ok_url,
            email=partner.email or move.company_id.email or "", name=partner.name, company=move.company_id.name,
            lang=lang, rnd=str(int(time.time() * 1000)),
        )
        return {"url": config["gateway"], "fields": form}

    # ------------------------------------------------------------------ callback
    @api.model
    def _handle_callback(self, params):
        """CMI's server-to-server result. Returns the one-line answer CMI expects."""
        oid = params.get("oid") or params.get("ReturnOid") or ""
        tx = self.sudo().search([("name", "=", oid)], limit=1)
        if not tx:
            _logger.warning("CMI callback for unknown school order %s", oid)
            return ma_cmi.REFUSE
        config = self._cmi_config(tx.company_id)
        if not config["store_key"] or not ma_cmi.verify(params, config["store_key"]):
            _logger.warning("CMI callback with an invalid signature for school order %s", oid)
            return ma_cmi.REFUSE
        # Two deliveries of the same result must not record two payments.
        self.env.cr.execute(SQL("SELECT id FROM algharb_school_card_payment WHERE id = %s FOR UPDATE", tx.id))
        tx.invalidate_recordset()
        if tx.state == "done":
            return ma_cmi.CAPTURE
        info = {
            "cmi_trans_id": params.get("TransId") or False,
            "cmi_code": params.get("ProcReturnCode") or False,
            "cmi_error": (params.get("ErrMsg") or "")[:250] or False,
            "card_pan": params.get("MaskedPan") or False,
        }
        if ma_cmi.format_amount(params.get("amount") or 0) != ma_cmi.format_amount(tx.amount) \
                or (params.get("currency") or ma_cmi.MAD) != ma_cmi.MAD:
            tx.write({**info, "state": "failed", "cmi_error": "Amount or currency differs from the order"})
            return ma_cmi.REFUSE
        if ma_cmi.outcome(params) != "approved":
            tx.write({**info, "state": "declined"})
            return ma_cmi.ACKNOWLEDGE
        move = tx.move_id.sudo()
        if move.payment_state in ("paid", "in_payment") or move.currency_id.compare_amounts(move.amount_residual, tx.amount) < 0:
            # Paid meanwhile (e.g. at the school's desk): not captured, the card hold is released.
            tx.write({**info, "state": "failed", "cmi_error": "Invoice already paid; card not charged"})
            return ma_cmi.ACKNOWLEDGE
        payment = tx._record_payment()
        tx.write({**info, "state": "done", "payment_id": payment.id})
        return ma_cmi.CAPTURE

    def _record_payment(self):
        self.ensure_one()
        move = self.move_id.sudo()
        wizard = self.env["account.payment.register"].sudo().with_company(move.company_id).with_context(
            active_model="account.move", active_ids=move.ids,
        ).create({
            "journal_id": self._journal().id,
            "amount": self.amount,
            "payment_date": fields.Date.context_today(self),
            "communication": f"{self.env._('Card')} CMI {self.name} {move.name}",
        })
        return wizard._create_payments()[:1]
