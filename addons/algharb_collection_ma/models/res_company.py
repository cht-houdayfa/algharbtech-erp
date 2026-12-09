from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.collection import CollectionError, check_level_days


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_reminder_days_1 = fields.Integer(string="Friendly Reminder After (days)", default=7)
    algharb_reminder_days_2 = fields.Integer(string="Firm Reminder After (days)", default=30)
    algharb_reminder_days_3 = fields.Integer(string="Formal Notice After (days)", default=60)
    algharb_reminder_auto = fields.Boolean(
        string="Automatic Payment Reminders",
        help="Every morning, email each customer the reminder now due, in the customer's language.")
    algharb_reminder_attach_pdf = fields.Boolean(string="Attach Invoice PDFs to Reminders", default=True)

    def _algharb_level_days(self):
        self.ensure_one()
        return (self.algharb_reminder_days_1, self.algharb_reminder_days_2, self.algharb_reminder_days_3)

    @api.constrains("algharb_reminder_days_1", "algharb_reminder_days_2", "algharb_reminder_days_3")
    def _check_algharb_reminder_days(self):
        for company in self:
            try:
                check_level_days(company._algharb_level_days())
            except CollectionError:
                raise ValidationError(self.env._("Reminder days must be three increasing numbers, the first at least 1.")) from None
