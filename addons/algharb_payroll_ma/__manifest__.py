{
    "name": "Algharb - Morocco Payroll",
    "version": "19.0.0.1.0",
    "summary": "Moroccan payroll: CNSS, AMO, IR and payslips",
    "category": "Human Resources/Payroll",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["hr", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_payslip_views.xml",
        "report/payslip_report.xml",
    ],
    "installable": True,
}
