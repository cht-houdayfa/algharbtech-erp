{
    "name": "Algharb - SaaS company database",
    "version": "19.0.0.1.0",
    "summary": "Inside each subscribed company's database: subscription state, suspension and user limit",
    "description": """
Installed in the template of the subscription service, so in every company's database. The control
database writes the subscription state and the plan's number of users here. A suspended or cancelled
company cannot log in, and cannot add more internal users than its plan includes. The frontend reads
the state to explain why logging in is refused.
""",
    "category": "Hidden",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_frontend_auth"],
    "installable": True,
}
