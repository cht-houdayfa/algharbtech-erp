{
    "name": "Algharb - Approval Chains",
    "version": "19.0.1.0.0",
    "summary": "Employee requests with an approval chain per request type: steps, conditions, substitutes, reminders",
    "description": """
Each company sets, for every type of request, the steps it goes through: the direct manager, the department's
manager, a role (HR, accounting, director) or a named person, with an optional condition on days or amount.
An absent approver is replaced by their substitute, a step left unanswered is reminded then escalated to HR,
nobody approves their own request, and every decision is kept.
""",
    "category": "Human Resources",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["hr", "algharb_push"],
    "data": [
        "security/security.xml",
        "security/ir.model.access.csv",
        "data/cron.xml",
    ],
    "installable": True,
}
