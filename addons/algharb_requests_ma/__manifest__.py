{
    "name": "Algharb - Employee Self-service",
    "version": "19.0.1.3.0",
    "summary": "Employees ask for leave and certificates and see their payslips, from their phone, in ar/fr/en",
    "description": """
Each employee has an account (invited by HR) with their leave balance (Labour Code art. 231 and 232), requests
for annual leave, family-event, birth, maternity and sickness leave, work and salary certificates, salary
advances and loans, expense claims with receipts, overtime,
and their validated payslips. Requests follow the company's approval chains (algharb_workflow_ma); an approved leave is
recorded as time off, so the payslip and attendance see it.
""",
    "category": "Human Resources",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_workflow_ma", "algharb_payroll_ma", "algharb_payroll_holidays_ma", "algharb_frontend_auth"],
    "data": [
        "security/security.xml",
        "data/leave_types.xml",
        "report/certificate.xml",
    ],
    "installable": True,
}
