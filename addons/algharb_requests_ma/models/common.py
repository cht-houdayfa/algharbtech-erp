from odoo import api, models
from odoo.exceptions import AccessError

OPTION = "self_service"  # the option of the subscription (algharb_saas_ma)


class AlgharbSelfTools(models.AbstractModel):
    _name = "algharb.self.tools"
    _description = "Self-service helpers"

    @api.model
    def _algharb_enabled(self):
        """Whether the company subscribes to the option. Outside the subscription service it is available."""
        params = self.env["ir.config_parameter"].sudo()
        if not params.get_param("algharb_saas.state"):
            return True
        return OPTION in (params.get_param("algharb_saas.addons") or "").split(",")

    @api.model
    def _algharb_require(self):
        if not self._algharb_enabled():
            raise AccessError(self.env._("Your subscription does not include employee self-service."))

    @api.model
    def _algharb_check_hr(self, manager=False):
        group = "hr.group_hr_manager" if manager else "hr.group_hr_user"
        if not self.env.user.has_group(group):
            raise AccessError(self.env._("Only human resources can do this."))
        self._algharb_require()

    @api.model
    def _algharb_me(self):
        """The employee record of the signed-in account in the current company."""
        self._algharb_require()
        employee = self.env["hr.employee"]._algharb_of_user(self.env.user, self.env.company)
        if not employee:
            raise AccessError(self.env._("Your account is not linked to an employee record: ask human resources."))
        return employee
