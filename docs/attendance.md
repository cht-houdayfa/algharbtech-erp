# Attendance (الحضور والانصراف / Présences)

Addon `addons/algharb_attendance_ma`, screens under `/attendance`, phone clock page at `/clock`.
It only inherits from Odoo (`hr`); Odoo itself is not modified.

## Hundreds of employees

The Employees tab is a table of 50 per page, searched and filtered on the server (name, job, device number,
department, working hours, phone state). Selected employees (or all results) can be given working hours or a
department, or have phone clock-in opened (in groups of 20, with a file of the links) or closed. Device numbers
can be filled in an Excel file downloaded from the screen and checked before they are recorded.

## Where readings come from

- **Device file**: Excel or CSV exported by a terminal (number + date and time). Checked first, then
  recorded; loading the same file again adds nothing.
- **Webhook**: `POST /api/attendance/punches` on the company's address, with the secret created under
  Attendance > Settings (shown once):

  ```
  Authorization: Bearer <secret>
  {"punches": [{"code": "12", "at": "2026-12-28 08:31:00", "direction": "in"}]}
  ```

  `at` is Moroccan local time; at most 1000 readings (512 KB) a call.
- **Phone**: the employee presses the button inside the radius of a company site. The position is
  read at the press only; distance and accuracy are kept (no coordinates) and erased after
  `algharb_attendance.location_months` months (default 12). One phone per account.
- **Corrections**: added or cancelled by an attendance manager with a written reason. Readings are
  never edited or deleted.

Direct connection to a given terminal model (push/SDK protocols) is not built yet: it needs the
model to test with.

## Subscription

Devices (`att_devices`) and phone clock-in (`att_mobile`) are options of a subscribed company
(control database, Subscriptions > Options, price 0 until set). Phone clock-in is priced per
employee it is opened to. An installation without subscription (no `algharb_saas.state`) has both.
Company databases created before this addon need it installed once.

## Before real use

- Morocco's data protection authority forbids biometrics for staff time keeping
  (deliberation 478-2013): use cards, PIN codes or phones.
- Phone location of employees: have a lawyer confirm the CNDP declaration or authorisation and the
  wording of the employee notice.
- Lateness and hours are shown for checking; nothing is copied into payslips.
