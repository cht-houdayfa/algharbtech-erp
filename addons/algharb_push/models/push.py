import json
import logging
from datetime import timedelta

from odoo import api, fields, models, tools
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

MAX_DEVICES = 10          # devices one person may keep turned on
APP_LANGS = {"ar": "ar", "fr": "fr"}  # Odoo language prefix -> the app's language (anything else: English)


def app_lang(lang):
    """'ar_001' -> 'ar', 'fr_FR' -> 'fr', anything else -> 'en' (the app's address prefix)."""
    return APP_LANGS.get((lang or "").split("_")[0], "en")


class MailPushDevice(models.Model):
    _inherit = "mail.push.device"

    algharb_app = fields.Boolean(string="Algharb App", index=True,
                                 help="Turned on from the Algharb web app: gets the app's notifications only.")
    algharb_user_id = fields.Many2one("res.users", string="User", index=True, ondelete="cascade")


class MailThread(models.AbstractModel):
    _inherit = "mail.thread"

    def _web_push_get_partners_parameters(self, partner_ids):
        # Odoo's chat notifications open Odoo's own screens: the app's devices don't get them.
        devices, private_key, public_key = super()._web_push_get_partners_parameters(partner_ids)
        return devices.filtered(lambda d: not d.algharb_app), private_key, public_key


class AlgharbPushSent(models.Model):
    """Notifications sent with a key (bus approaching stop X on today's trip...), so each is sent only once."""
    _name = "algharb.push.sent"
    _description = "Sent Notification"

    key = fields.Char(required=True, index=True)
    user_id = fields.Many2one("res.users", required=True, ondelete="cascade", index=True)

    _key_user_uniq = models.Constraint("UNIQUE(key, user_id)", "Already sent.")

    @api.model
    def _algharb_purge(self):
        self.search([("create_date", "<", fields.Datetime.now() - timedelta(days=31))]).unlink()


class AlgharbPush(models.AbstractModel):
    _name = "algharb.push"
    _description = "Algharb Notifications"

    @api.model
    def _vapid_public_key(self):
        """The key browsers subscribe with. A pair set in the Odoo configuration file is shared by every database;
        when it changes, devices subscribed with the old one are forgotten (they could no longer be reached)."""
        params = self.env["ir.config_parameter"].sudo()
        private, public = (tools.config.get("algharb_push_vapid_private_key"),
                           tools.config.get("algharb_push_vapid_public_key"))
        if private and public and params.get_param("mail.web_push_vapid_public_key") != public:
            self.env["mail.push.device"].sudo().search([]).unlink()
            params.set_param("mail.web_push_vapid_private_key", private)
            params.set_param("mail.web_push_vapid_public_key", public)
        return self.env["mail.push.device"].sudo().get_web_push_vapid_public_key()

    @api.model
    def _send(self, users, message, path, tag=None, key=None):
        """Notifies these users on every device where they turned notifications on.

        message(env) -> (title, body) is called in each recipient's language; path is the app's page without the
        language ('/parent/services'); tag replaces an earlier notification with the same tag on the device; with a
        key a person gets it once only. Sending happens in the background (Odoo's web push job)."""
        users = users.sudo().filtered(lambda u: u.active)
        if key:
            Sent = self.env["algharb.push.sent"].sudo()
            done = Sent.search([("key", "=", key), ("user_id", "in", users.ids)]).user_id
            users -= done
            if users:
                Sent.create([{"key": key, "user_id": u.id} for u in users])
        if not users:
            return 0
        devices = self.env["mail.push.device"].sudo().search([("algharb_app", "=", True),
                                                               ("algharb_user_id", "in", users.ids)])
        if not devices:
            return 0
        rows, texts = [], {}
        for device in devices:
            lang = device.algharb_user_id.lang or "en_US"
            if lang not in texts:
                title, body = message(self.with_context(lang=lang).env)
                texts[lang] = json.dumps({
                    "title": (title or "")[:120], "body": (body or "")[:400],
                    "url": f"/{app_lang(lang)}{path or ''}", "tag": tag, "lang": app_lang(lang),
                    "dir": "rtl" if app_lang(lang) == "ar" else "ltr",
                })
            rows.append({"mail_push_device_id": device.id, "payload": texts[lang]})
        self.env["mail.push"].sudo().create(rows)
        self.env.ref("mail.ir_cron_web_push_notification")._trigger()
        return len(rows)


class ResUsers(models.Model):
    _inherit = "res.users"

    @api.model
    def algharb_push_key(self):
        """The public key the browser subscribes with, and how many devices the user turned on."""
        count = self.env["mail.push.device"].sudo().search_count([("algharb_user_id", "=", self.env.uid),
                                                                  ("algharb_app", "=", True)])
        return {"key": self.env["algharb.push"]._vapid_public_key(), "devices": count}

    @api.model
    def algharb_push_subscribe(self, endpoint, keys, expiration=None, previous=None):
        """Turns notifications on for this device (the browser's subscription), for the signed-in user only."""
        endpoint = str(endpoint or "")
        if not endpoint.startswith("https://") or len(endpoint) > 2000:
            raise UserError(self.env._("This browser's notification address is not valid."))
        if not isinstance(keys, dict) or not keys.get("p256dh") or not keys.get("auth"):
            raise UserError(self.env._("This browser's notification keys are missing."))
        keys = {"p256dh": str(keys["p256dh"])[:200], "auth": str(keys["auth"])[:100]}
        Device = self.env["mail.push.device"].sudo()
        self.env["algharb.push"]._vapid_public_key()
        endpoints = [endpoint] + ([str(previous)] if previous else [])
        # The same browser may have belonged to someone else (shared computer): it now belongs to this user.
        device = Device.search([("endpoint", "in", endpoints)], limit=1)
        vals = {"endpoint": endpoint, "keys": json.dumps(keys), "partner_id": self.env.user.partner_id.id,
                "algharb_app": True, "algharb_user_id": self.env.uid,
                "expiration_time": fields.Datetime.now() + timedelta(milliseconds=float(expiration))
                if isinstance(expiration, (int, float)) and expiration > 0 else False}
        if device:
            device.write(vals)
        else:
            Device.create(vals)
        mine = Device.search([("algharb_user_id", "=", self.env.uid), ("algharb_app", "=", True)],
                             order="write_date desc, id desc")
        mine[MAX_DEVICES:].unlink()
        return {"ok": True, "devices": min(len(mine), MAX_DEVICES)}

    @api.model
    def algharb_push_unsubscribe(self, endpoint):
        """Turns notifications off for this device."""
        self.env["mail.push.device"].sudo().search([("endpoint", "=", str(endpoint or "")),
                                                    ("algharb_user_id", "=", self.env.uid)]).unlink()
        return {"ok": True}

    @api.model
    def algharb_push_test(self):
        """Sends a test notification to the user's devices."""
        sent = self.env["algharb.push"]._send(
            self.env.user, lambda env: (env._("Notifications are on"),
                                        env._("You will be told here when something needs you.")),
            "/", tag="algharb-test")
        if not sent:
            raise UserError(self.env._("Notifications are not turned on on any of your devices."))
        return {"ok": True, "sent": sent}
