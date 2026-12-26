{
    "name": "Algharb - Private schools",
    "version": "19.0.0.49.0",
    "summary": "Moroccan private schools: pupils, classes, school fees billed monthly to families, collection",
    "description": """
School years, levels (preschool to high school) with their monthly tuition and yearly registration
fee, classes with their capacity, pupils (Massar code, guardian billed), transport and canteen
options, sibling discount and scholarships. Each month, one customer invoice per family gathers the
fees of its children, due by the 10th; each fee is billed once per pupil and month. Families' balances, payments in
cash, cheque or transfer settled on the oldest invoices first, and payment receipts.
Daily roll call (absent, late, justified), subjects with coefficients per level, marks of four tests per
term, averages, ranks, mentions and printable report cards; school-branded receipts, family statements
and overdue fee reminders by email in each family's language.
End of the school year: yearly averages and ranks, the class council's decision (promoted, repeats, completed,
leaves) proposed from the pass average, closing of the year, re-enrolment of the pupils in the next year's
classes with their re-enrolment fee billed ahead, a history of each pupil's years and school certificates.
Teachers, the subjects and classes they teach and their weekly hours; rooms; the weekly timetable of each class,
teacher and room without clashes; a teachers' area of the web frontend (by invitation) where each teacher sees
their timetable and takes the roll call and enters the marks of their own classes and subjects only.
Online admissions: a public form where new families apply for a level of the coming school year, a reference and a link
to follow the application, seats left per level and a waiting list when a level is full, and the office's decision:
accepting enrols the child in a class (in the family already known by phone or email, or a new one) and bills the
registration fee at once; families are told of each decision by email in their language.
Class diary (cahier de textes): what was done in each lesson and the homework set, per class, subject and day,
written by the teachers of their own classes. Announcements to the whole school, one level or one class (teachers to
their classes), shown in the parents' area and emailed if asked; conversations between families and the office.

Director's dashboard: seats, fees billed and collected by month, overdue families, absences of the last 30 days,
results of the latest term and the class diary of the week, per class.

School transport: buses, routes with their stops and times, pupils on a route and stop within the bus's seats, a
monthly fee per route (else the school's), riders' lists for drivers. Canteen: monthly subscription or per-meal plan,
the daily list of who ate (per-meal pupils billed the next month), weekly menus shown to parents, allergies.

VAT treatment of each fee kind is a company setting: private education is VAT exempt (CGI art. 91),
the treatment of transport and canteen is to be confirmed by a chartered accountant.

Quick observations during lessons (never marks), competency grids per subject, level and term that the director
publishes, and the teachers' ratings of each pupil's mastery (not mastered, in progress, mastered), printed on the
report card; daily observations are deleted one year after the end of their school year.

School-family contract (standard contract of 2023, framework bill 59.21 art. 50): the fees of each level per school
year (fixed once the year starts, increases with their reason announced before re-enrolment), the school's clauses in
each language, one contract per pupil and year with that pupil's fees, signed online by the guardian or recorded as
signed on paper, with a SHA-256 fingerprint; pupils' document requests issued within 72 hours.

Payment plans: a family pays each month, each term or the whole year in advance (with the school's discount on the
tuition), billed at the start of each period. Cheques received from families, post-dated or not, kept in a portfolio
until the date written on them, deposited at the bank on a printable deposit slip (which records the payments), given
back, or bounced (the payment is cancelled, the bank's fee billed, a replacement cheque followed).

Marks monitoring: each level's assessment scheme (1 to 4 tests a term, integrated activities and oral with a weight,
marks out of 10 in primary and out of 20 otherwise, as Massar); absent, exempted and make-up marks; a deadline per
term, marks handed in by the teacher and validated by the director, every later change logged with its reason; the
class council of each term with printable minutes (results, distribution, pupils to watch, honour roll down to
reprimand) feeding the year end; analysis by class, subject and teacher, and an early warning on a low average or a
fall between the terms.

Payments split by pupil and fee: the family's invoice stays one in accounting, but the office records what a payment
settles for each pupil and fee (a cheque too); otherwise payments settle registration, then tuition, then the other
services. Receipts, the family statement and the dashboard show amounts by pupil and fee.

Each fee posts to its own services revenue account (7124), so transport, canteen, tuition and registration show
separately in the books; the dashboard gives billed, collected and due per fee for the school year.

Overdue reminders list what is late for each pupil and fee, by email or as a WhatsApp message the office sends from
its phone; each family keeps the history. The office records what a late family promises to pay and by when; the
dashboard lists the promises due today and those not kept.

Guardians: each family's guardian with their relation to the pupils and identity card number, an optional second
guardian, and the person billed when someone else pays: their name is printed on the family's next invoices and receipts,
while its account stays one.

Daily cash closing: every cash payment goes to the school's register with small expenses and bank deposits; each day the
notes and coins are counted, a difference is explained and booked, and the day is locked (only the director reopens it),
with a printable report.
""",
    "category": "Education",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "mail", "auth_signup", "algharb_frontend_auth", "algharb_l10n_ma"],
    "data": [
        "security/security.xml",
        "security/ir.model.access.csv",
        "views/school_views.xml",
        "report/school_reports.xml",
        "data/mail_templates.xml",
        "data/year_end_cron.xml",
        "data/tracking_cron.xml",
        "report/school_certificate.xml",
        "views/teacher_views.xml",
        "data/admission_sequence.xml",
        "views/admission_views.xml",
        "views/diary_views.xml",
        "views/services_views.xml",
        "data/observation_purge_cron.xml",
        "data/health_purge_cron.xml",
        "data/privacy_purge_cron.xml",
        "data/announcement_cron.xml",
        "data/remind_cron.xml",
        "report/school_contract.xml",
        "data/cheque_sequence.xml",
        "report/school_cheque_deposit.xml",
        "report/school_council.xml",
        "report/school_invoice.xml",
        "report/school_cash.xml",
        "data/leaving_sequence.xml",
        "report/school_leaving.xml",
    ],
    "installable": True,
}
