import secrets
from datetime import timedelta

from odoo import fields, models

SIGNUP = "signup"


class ResPartner(models.Model):
    """Invitation links of the web frontend (staff, teachers, bus crews, parents): Odoo's signup token, made unique
    per link. Each new link carries its own mark in the token's type, so a new link replaces the previous one and a
    link can be cancelled alone; the account itself is untouched. The link stops working once the person sets their
    password (Odoo's own rule) or after its validity."""
    _inherit = "res.partner"

    algharb_invite_sent_at = fields.Datetime(string="Invitation Link Made", copy=False, groups="base.group_system")
    algharb_invite_expires = fields.Datetime(string="Invitation Link Expires", copy=False, groups="base.group_system")

    def _algharb_invite_token(self):
        """A new invitation token (the previous link stops working)."""
        self.ensure_one()
        partner = self.sudo()
        partner.signup_prepare(signup_type=f"{SIGNUP}:{secrets.token_hex(6)}")
        hours = int(self.env["ir.config_parameter"].sudo().get_param("auth_signup.signup.validity.hours", 144))
        now = fields.Datetime.now()
        partner.write({"algharb_invite_sent_at": now, "algharb_invite_expires": now + timedelta(hours=hours)})
        return partner._generate_signup_token(expiration=hours)

    def _algharb_invite_cancel(self):
        """The invitation link stops working; the account stays as it is."""
        for partner in self.sudo():
            if (partner.signup_type or "").startswith(SIGNUP):
                partner.signup_cancel()
            partner.algharb_invite_expires = False

    def _algharb_invite_info(self):
        """{"expires": ISO UTC, "sent_at": ...} while a link of ours still works, else None."""
        self.ensure_one()
        partner = self.sudo()
        if not (partner.signup_type or "").startswith(f"{SIGNUP}:") or not partner.algharb_invite_expires \
                or partner.algharb_invite_expires <= fields.Datetime.now() or partner.user_ids.filtered("login_date"):
            return None
        return {"expires": partner.algharb_invite_expires.isoformat() + "Z",
                "sent_at": partner.algharb_invite_sent_at.isoformat() + "Z" if partner.algharb_invite_sent_at else None}
