import datetime
from zoneinfo import ZoneInfo

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

MANAGER = "algharb_attendance_ma.group_attendance_manager"
CLOCK = "algharb_attendance_ma.group_attendance_clock"
DEVICES, MOBILE = "att_devices", "att_mobile"
TZ_PARAM = "algharb_attendance.tz"
DEFAULT_TZ = "Africa/Casablanca"


class AlgharbAttendanceTools(models.AbstractModel):
    """What every part of attendance needs: the subscription's options, access and the company's local time."""
    _name = "algharb.attendance.tools"
    _description = "Attendance helpers"

    @api.model
    def _algharb_has(self, feature):
        """Whether the company subscribes to an option. Outside the subscription service (no state written by
        the control database) every option is available."""
        params = self.env["ir.config_parameter"].sudo()
        if not params.get_param("algharb_saas.state"):
            return True
        return feature in (params.get_param("algharb_saas.addons") or "").split(",")

    @api.model
    def _algharb_require(self, feature):
        if not self._algharb_has(feature):
            raise UserError(self.env._("Your subscription does not include this option."))

    @api.model
    def _algharb_check_manager(self):
        if not self.env.user.has_group(MANAGER):
            raise AccessError(self.env._("Only attendance managers can do this."))

    @api.model
    def _algharb_tz(self):
        return ZoneInfo(self.env["ir.config_parameter"].sudo().get_param(TZ_PARAM) or DEFAULT_TZ)

    @api.model
    def _algharb_to_utc(self, local):
        """A naive local time -> naive UTC, as Odoo stores datetimes."""
        return local.replace(tzinfo=self._algharb_tz()).astimezone(datetime.timezone.utc).replace(tzinfo=None)

    @api.model
    def _algharb_to_local(self, utc):
        return utc.replace(tzinfo=datetime.timezone.utc).astimezone(self._algharb_tz()).replace(tzinfo=None)

    @api.model
    def _algharb_now_local(self):
        return self._algharb_to_local(fields.Datetime.now())
