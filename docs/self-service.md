# خدمات الموظفين وسلاسل الموافقات · Libre-service salarié · Employee self-service

Modules: `algharb_workflow_ma` (the approval-chain engine) and `algharb_requests_ma` (leave, certificates, payslips).
Both only inherit from Odoo; nothing in Odoo's source changes.

## Who uses what

| Screen | Who | What |
| --- | --- | --- |
| `/me` | every employee with an account | balance, new request, own requests, payslips |
| `/me/approvals` | whoever a step waits for | approve, send back, refuse; choose a substitute |
| `/self-service` | human resources (settings: HR managers) | invitations, direct managers, opening balances, chains, public holidays |

Human resources invite each employee: the login is the work e-mail, else the mobile number, and the link (valid
6 days) is sent by WhatsApp or SMS. The account is a portal account: it needs no paid Odoo user.

The employees of `/self-service` are shown 50 per page, searched by name or job and filtered by department and
account state; a manager is chosen by typing part of their name.

## Approval chains

Each request type has ordered steps. A step names the direct manager, the department manager, human resources,
accounting, the director or one person, can apply only above a number of days, and has a reminder delay.

- The chain is copied onto the request when it is sent: editing a type does not move requests already on their way.
- Nobody decides on their own request. A step with nobody left falls back to HR, then the director.
- An absent approver (approved leave, or a substitution period) is replaced by their substitute.
- A reminder after the delay (48 h by default); after twice the delay HR is added.

## Leave rules applied (Moroccan Labour Code)

To be confirmed by an accountant or labour lawyer before production use.

- Annual leave: 1.5 working days a month (2 under 18), +1.5 per 5 years of service, 30 at most (art. 231, 232),
  counted from the balance HR enters, else from hiring, over the two years that may be carried over (art. 240).
- Birth: 3 days (art. 269). Maternity: 14 weeks (art. 152). Sickness above 4 days: medical certificate (art. 271).
- Family events (art. 274) and these leaves can be sent back for correction, not refused.
- Public holidays with a fixed date are recorded automatically; HR adds the religious ones each year.

## Option

`self_service` is a subscription option (price 0 until set under Subscriptions > Options). A database with no
subscription control (single company) has it on.
