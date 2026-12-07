{
    "name": "Algharb - Morocco Payroll",
    "version": "19.0.0.4.0",
    "summary": "Moroccan payroll: CNSS, AMO, IR, payslips and Damancom declaration",
    "category": "Human Resources/Payroll",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["hr", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_payslip_views.xml",
        "views/algharb_cnss_declaration_views.xml",
        "views/algharb_ir_declaration_views.xml",
        "views/hr_employee_views.xml",
        "report/payslip_report.xml",
    ],
    "installable": True,
}
