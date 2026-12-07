{
    "name": "Algharb - Morocco Payroll Time Off",
    "version": "19.0.0.1.0",
    "summary": "Fill Moroccan payslips from validated time off: paid leave, unpaid absence, sick leave",
    "category": "Human Resources/Payroll",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_payroll_ma", "hr_holidays"],
    "data": [
        "data/hr_leave_data.xml",
        "views/hr_leave_type_views.xml",
        "views/algharb_payslip_views.xml",
    ],
    "auto_install": True,
    "installable": True,
}
