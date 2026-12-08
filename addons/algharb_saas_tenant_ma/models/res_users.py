from odoo import api, models
from odoo.exceptions import AccessDenied, UserError

BLOCKED = ("suspended", "cancelled")


class ResUsers(models.Model):
    _inherit = "res.users"

    @api.model
    def _algharb_subscription(self):
        params = self.env["ir.config_parameter"].sudo()
        max_users = params.get_param("algharb_saas.max_users")
        return {
            "state": params.get_param("algharb_saas.state") or "",
            "trialEnd": params.get_param("algharb_saas.trial_end") or "",
            "plan": params.get_param("algharb_saas.plan") or "",
            "maxUsers": int(max_users) if max_users and max_users.isdigit() else 0,
        }

    def _check_credentials(self, credential, env):
        # Outside the subscription service (no state written) nothing changes.
        if self._algharb_subscription()["state"] in BLOCKED:
            raise AccessDenied()
        return super()._check_credentials(credential, env)

    @api.model
    def algharb_subscription_info(self):
        """For the frontend's Subscription page: the plan, and whether the caller may see the billing
        (the company's administrators only)."""
        info = self._algharb_subscription()
        users = self.sudo().with_context(active_test=True).search_count([
            ("share", "=", False), ("id", "!=", self.env.ref("base.user_root").id),
        ])
        return {**info, "users": users, "admin": self.env.user.has_group("base.group_system")}

    def _algharb_check_user_limit(self):
        limit = self._algharb_subscription()["maxUsers"]
        if not limit:
            return
        count = self.sudo().with_context(active_test=True).search_count([
            ("share", "=", False), ("id", "!=", self.env.ref("base.user_root").id),
        ])
        if count > limit:
            raise UserError(self.env._(
                "Your plan includes %(limit)s users and this would make %(count)s. "
                "Deactivate a user or change your plan.", limit=limit, count=count))

    @api.model_create_multi
    def create(self, vals_list):
        users = super().create(vals_list)
        if users.filtered(lambda u: not u.share):
            users._algharb_check_user_limit()
        return users

    def write(self, vals):
        result = super().write(vals)
        if {"active", "group_ids", "share"} & set(vals):
            self._algharb_check_user_limit()
        return result
