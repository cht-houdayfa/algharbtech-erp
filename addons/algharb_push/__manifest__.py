{
    "name": "Algharb - Push Notifications",
    "version": "19.0.0.1.0",
    "summary": "Notifications on phones and computers for the Algharb web app (installed or in the browser)",
    "description": """
Lets each user turn on notifications on their devices from the Algharb web app, and lets the other
Algharb modules send them (bus approaching, a message from the school, an order waiting for approval).

Built on Odoo's own web push (mail.push.device, mail.push and its sending job, VAPID keys): the app's
devices are kept apart so that Odoo's chat notifications are not sent to them. Each notification is
written in the recipient's language and opens the right page of the app. A notification with a key is
sent once per person (for example once per trip and stop).

One VAPID key pair can be shared by every company database: set algharb_push_vapid_private_key and
algharb_push_vapid_public_key in the Odoo configuration file; otherwise each database makes its own.
""",
    "category": "Productivity",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["mail", "algharb_frontend_auth"],
    "data": [
        "security/ir.model.access.csv",
        "data/push_cron.xml",
    ],
    "installable": True,
}
