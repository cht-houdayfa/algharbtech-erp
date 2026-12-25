from odoo import fields, models

VAT_CHOICES = [("0", "Exempt"), ("10", "10%"), ("20", "20%")]


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_transport_fee = fields.Monetary(string="Monthly Transport Fee", currency_field="currency_id")
    algharb_school_canteen_fee = fields.Monetary(string="Monthly Canteen Fee", currency_field="currency_id")
    algharb_school_sibling_discount = fields.Float(
        string="Sibling Discount (%)", default=0.0,
        help="Discount on the tuition of the second child of a family and the next ones.",
    )
    algharb_school_vat_tuition = fields.Selection(
        VAT_CHOICES, string="VAT on Tuition and Registration", default="0",
        help="Private education is exempt from VAT (CGI art. 91).",
    )
    algharb_school_vat_transport = fields.Selection(
        VAT_CHOICES, string="VAT on Transport", default="0", help="To be confirmed by your chartered accountant.",
    )
    algharb_school_vat_canteen = fields.Selection(
        VAT_CHOICES, string="VAT on Canteen", default="0", help="To be confirmed by your chartered accountant.",
    )
    algharb_school_vat_insurance = fields.Selection(
        VAT_CHOICES, string="VAT on Insurance", default="0", help="To be confirmed by your chartered accountant.",
    )
    algharb_school_obs_enabled = fields.Boolean(
        string="Observations During Lessons", default=True,
        help="Teachers note quick observations during lessons; families get a weekly summary.")
    algharb_school_comp_enabled = fields.Boolean(
        string="Competency Assessment", default=True,
        help="The director publishes competency grids and teachers rate each pupil's mastery.")
    algharb_school_insurance_note = fields.Char(
        string="School Insurance", translate=True,
        help="Shown on the school-family contract, e.g. insurer and what the registration fee includes.")
    # What families must be told of the insurance contract (law 59.21, article 39), shown in the parents' area.
    algharb_school_insurer = fields.Char(string="Insurance Company")
    algharb_school_insurance_premium = fields.Monetary(
        string="Insurance Premium per Pupil", currency_field="currency_id",
        help="What the school pays the insurer for each pupil and year, as written in the insurance contract.")
    algharb_school_insurance_cover = fields.Text(string="Insurance Cover", translate=True)
    algharb_school_insurance_steps = fields.Text(string="What to Do after an Accident", translate=True)

    def _algharb_insurance_info(self):
        """What families are told of the school insurance, in the language of the environment."""
        self.ensure_one()
        return {"insurer": self.algharb_school_insurer or "", "premium": self.algharb_school_insurance_premium,
                "cover": self.algharb_school_insurance_cover or "", "steps": self.algharb_school_insurance_steps or ""}
