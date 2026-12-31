# خدمات الموظفين وسلاسل الموافقات · Libre-service salarié · Employee self-service

Modules: `algharb_workflow_ma` (the approval-chain engine) and `algharb_requests_ma` (leave, certificates, advances and loans, expense claims, payslips).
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
accounting, the director or one person, can apply only above a number of days (or an amount, for advances and
loans), and has a reminder delay.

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

## Salary advances and loans

Default chain: direct manager, HR, and the director above 3,000 MAD. Once approved, the advance or loan is created
in payroll and the payslips take the instalments; accounting records the payment from the advance's page
(Payroll > Advances).

- Advance: at most one monthly base salary (HR managers can change this, 0 to 6), repaid over 1 to 6 months from
  the current month.
- Loan: repaid over 1 to 60 months from the next month. All running loans together take at most a tenth of the
  wage (art. 386), also enforced when HR enters a loan directly.
- One running or waiting advance, and one loan, at a time; a month's repayments cannot exceed the net salary.

To be confirmed by an accountant or labour lawyer: that the tenth is computed on the base salary.

## Expense claims

Up to 10 expenses per claim, each with its receipt (PDF or photo; photos are reduced on the phone before upload),
dated within the past year. Default chain: direct manager, then accounting. Once approved, the claim is added to
the earliest draft payslip ending on or after the approval date, else to the next one created. It is added to the
net to pay only: it is not in the CNSS, AMO or IR bases, and the payroll entry books it in account 6143.

To be confirmed by an accountant: the exemption conditions for each kind of expense (mission order, receipt in
the employee's name, ceilings for flat-rate allowances).

## Overtime

The employee gives the day and the hours (before or after the work, within two months). Default chain: direct
manager, then HR. Whoever decides sees what the clock-in records say about that day. Once approved, the hours are
split at the legal rates (art. 201) and added to the payslip of that month if it is still a draft, else to the next
one:

| | 6:00–21:00 | 21:00–6:00 |
|---|---|---|
| Working day | +25% | +50% |
| Weekly rest day or public holiday | +50% | +100% |

The weekly rest day is Sunday unless HR managers choose Friday or Saturday. Payroll can remove approved hours from
a draft payslip (hours that were not worked in the end); the request then says they will not be paid. Hours typed
by hand on a payslip are added to the approved ones, so they should not be entered twice.

To be confirmed by an accountant or labour lawyer: the annual overtime ceiling and its authorisation (not checked
by the system), the rates for agricultural work (6:00–21:00 is not their day period), and overtime for monthly
staff on a public holiday that is also worked as a normal day.

## Option

`self_service` is a subscription option (price 0 until set under Subscriptions > Options). A database with no
subscription control (single company) has it on.
