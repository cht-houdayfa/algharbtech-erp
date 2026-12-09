from odoo import fields, models


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_reminder_level = fields.Integer(string="Reminder Level", copy=False, readonly=True,
                                            help="Last reminder sent: 1 friendly, 2 firm, 3 formal notice.")
    algharb_reminder_date = fields.Date(string="Last Reminder", copy=False, readonly=True)
    algharb_promise_date = fields.Date(string="Promised Payment Date", copy=False, tracking=True)
    algharb_promise_note = fields.Char(string="Promise Note", copy=False)
