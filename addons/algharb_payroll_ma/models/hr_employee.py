from odoo import fields, models

from ..lib.ma_payroll import annual_leave_days, seniority_years


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    ma_cnss_name = fields.Char(
        string="Name for CNSS",
        groups="hr.group_hr_user",
        help="Full name in Latin letters, as registered at the CNSS. Used in the "
        "Damancom declaration when the employee's name is written in Arabic.",
    )
    algharb_rib = fields.Char(string="Bank Account (RIB)", groups="hr.group_hr_user", copy=False,
                              help="The 24 digits of the account the salary is paid to.")
    algharb_license_number = fields.Char(string="Driving License Number", groups="hr.group_hr_user", copy=False)
    algharb_license_expiry = fields.Date(string="Driving License Expiry", groups="hr.group_hr_user", copy=False)
    ma_seniority_date = fields.Date(
        string="Seniority Date",
        groups="hr.group_hr_user",
        help="Start of the service counted for the seniority bonus. Empty: the start of the first contract.",
    )
    ma_cimr_rate = fields.Float(
        string="CIMR Rate (employee)", digits=(4, 4), groups="hr.group_hr_user",
        help="Employee contribution to the CIMR or another retirement fund, as a share of the gross "
        "(e.g. 0.06 for 6%). Deducted from the net taxable income.",
    )
    ma_cimr_employer_rate = fields.Float(
        string="CIMR Rate (employer)", digits=(4, 4), groups="hr.group_hr_user",
        help="Employer contribution to the retirement fund, usually 1.3 times the employee's.",
    )
    ma_mutual_employee = fields.Float(
        string="Health Insurance (employee)", groups="hr.group_hr_user",
        help="Monthly employee share of the complementary health insurance (mutuelle). "
        "Deducted from the net taxable income.",
    )
    ma_mutual_employer = fields.Float(
        string="Health Insurance (employer)", groups="hr.group_hr_user",
        help="Monthly employer share of the complementary health insurance.",
    )
    algharb_element_ids = fields.One2many(
        "algharb.employee.element", "employee_id", string="Recurring Salary Elements", groups="hr.group_hr_user",
    )
    algharb_advance_ids = fields.One2many(
        "algharb.salary.advance", "employee_id", string="Advances and Loans", groups="hr.group_hr_user",
    )
    ma_annual_leave_days = fields.Float(
        string="Legal Annual Leave",
        compute="_compute_ma_annual_leave_days",
        groups="hr.group_hr_user",
        help="Paid leave per full year of service under the Labour Code: 1.5 working days a month "
        "(2 under 18) plus 1.5 days per 5 years of service, 30 days at most.",
    )

    def _compute_ma_annual_leave_days(self):
        today = fields.Date.context_today(self)
        for employee in self:
            years = seniority_years(employee._algharb_seniority_start(), today)
            minor = bool(employee.birthday) and seniority_years(employee.birthday, today) < 18
            employee.ma_annual_leave_days = float(annual_leave_days(years, minor))

    def _algharb_license_state(self):
        """'expired', 'soon' (within 30 days), 'valid' or '' when no expiry date is recorded."""
        self.ensure_one()
        expiry = self.sudo().algharb_license_expiry
        if not expiry:
            return ""
        days = (expiry - fields.Date.context_today(self)).days
        return "expired" if days < 0 else "soon" if days <= 30 else "valid"

    def _algharb_seniority_start(self):
        self.ensure_one()
        if self.ma_seniority_date:
            return self.ma_seniority_date
        starts = self.version_ids.filtered("contract_date_start").mapped("contract_date_start")
        return min(starts) if starts else False
