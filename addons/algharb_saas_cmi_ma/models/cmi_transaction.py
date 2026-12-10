import logging
import time

from odoo import api, fields, models
from odoo.tools import SQL

from odoo.addons.algharb_cmi_ma.lib import ma_cmi

_logger = logging.getLogger(__name__)


class CmiTransaction(models.Model):
    _name = "algharb.cmi.transaction"
    _description = "Card payment (CMI)"
    _order = "id desc"

    name = fields.Char("Order reference", required=True, readonly=True, copy=False)
    move_id = fields.Many2one("account.move", "Invoice", required=True, readonly=True, ondelete="restrict")
    tenant_id = fields.Many2one(related="move_id.algharb_tenant_id", store=True)
    currency_id = fields.Many2one(related="move_id.currency_id")
    amount = fields.Monetary(required=True, readonly=True)
    state = fields.Selection([
        ("pending", "Waiting for CMI"),
        ("done", "Paid"),
        ("declined", "Declined"),
        ("failed", "Not recorded"),
    ], default="pending", required=True, readonly=True)
    cmi_trans_id = fields.Char("CMI transaction", readonly=True)
    cmi_code = fields.Char("Return code", readonly=True)
    cmi_response = fields.Char("Response", readonly=True)
    cmi_error = fields.Char("Message", readonly=True)
    card_pan = fields.Char("Card", readonly=True)
    payment_id = fields.Many2one("account.payment", readonly=True)

    _name_unique = models.Constraint("UNIQUE(name)", "The order reference must be unique.")

    # ------------------------------------------------------------------ settings
    @api.model
    def _cmi_config(self):
        get = self.env["ir.config_parameter"].sudo().get_param
        return {
            "client_id": (get("algharb_cmi.client_id") or "").strip(),
            "store_key": (get("algharb_cmi.store_key") or "").strip(),
            "gateway": (get("algharb_cmi.gateway_url") or ma_cmi.TEST_GATEWAY).strip(),
            "callback": (get("algharb_cmi.callback_url") or "").strip(),
            "public_url": (get("algharb_saas.public_url") or "").strip().rstrip("/"),
        }

    @api.model
    def _cmi_ready(self):
        config = self._cmi_config()
        return bool(config["client_id"] and config["store_key"] and config["callback"])

    def _cmi_journal(self):
        company = self.move_id.company_id
        return self.env["account.journal"].search([("code", "=", "CMI"), ("company_id", "=", company.id)], limit=1) \
            or self.env["account.journal"].search([("type", "=", "bank"), ("company_id", "=", company.id)], limit=1)

    # ------------------------------------------------------------------ start
    @api.model
    def _start(self, move, lang, ok_url, fail_url):
        """A new order at CMI for what is left to pay on the invoice; returns the form to post."""
        config = self._cmi_config()
        amount = move.amount_residual
        oid = f"SUB{move.id}-{int(time.time() * 1000):x}"
        self.sudo().create({"name": oid, "move_id": move.id, "amount": amount})
        tenant = move.algharb_tenant_id
        fields_ = ma_cmi.request_fields(
            client_id=config["client_id"], store_key=config["store_key"], oid=oid, amount=amount,
            ok_url=ok_url, fail_url=fail_url, callback_url=config["callback"],
            shop_url=config["public_url"] or ok_url, email=tenant.email or move.partner_id.email or "",
            name=tenant.contact_name or move.partner_id.name, company=move.partner_id.name,
            lang=lang, rnd=str(int(time.time() * 1000)),
        )
        return {"url": config["gateway"], "fields": fields_}

    # ------------------------------------------------------------------ callback
    @api.model
    def _handle_callback(self, params):
        """CMI's server-to-server result. Returns the one-line answer CMI expects."""
        config = self._cmi_config()
        oid = params.get("oid") or params.get("ReturnOid") or ""
        if not config["store_key"] or not ma_cmi.verify(params, config["store_key"]):
            _logger.warning("CMI callback with an invalid signature for order %s", oid)
            return ma_cmi.REFUSE
        tx = self.sudo().search([("name", "=", oid)], limit=1)
        if not tx:
            _logger.warning("CMI callback for unknown order %s", oid)
            return ma_cmi.REFUSE
        # Two deliveries of the same result must not record two payments.
        self.env.cr.execute(SQL("SELECT id FROM algharb_cmi_transaction WHERE id = %s FOR UPDATE", tx.id))
        tx.invalidate_recordset()
        if tx.state == "done":
            return ma_cmi.CAPTURE
        info = {
            "cmi_trans_id": params.get("TransId") or False,
            "cmi_code": params.get("ProcReturnCode") or False,
            "cmi_response": params.get("Response") or False,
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
        move = tx.move_id
        if move.payment_state in ("paid", "in_payment") or move.currency_id.compare_amounts(move.amount_residual, tx.amount) < 0:
            # Paid meanwhile (e.g. by transfer): do not capture, the card hold is released.
            tx.write({**info, "state": "failed", "cmi_error": "Invoice already paid; card not charged"})
            return ma_cmi.ACKNOWLEDGE
        payment = tx._record_payment()
        tx.write({**info, "state": "done", "payment_id": payment.id})
        move.algharb_tenant_id._algharb_after_payment()
        return ma_cmi.CAPTURE

    def _record_payment(self):
        self.ensure_one()
        wizard = self.env["account.payment.register"].with_context(
            active_model="account.move", active_ids=self.move_id.ids,
        ).create({
            "journal_id": self._cmi_journal().id,
            "amount": self.amount,
            "payment_date": fields.Date.context_today(self),
            "communication": f"CMI {self.name}",
        })
        return wizard._create_payments()[:1]
