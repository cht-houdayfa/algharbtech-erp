{
    "name": "Algharb - Projects and timesheets",
    "version": "19.0.0.1.0",
    "summary": "Projects, tasks, time logged and time invoiced for the Algharb web frontend, on top of Odoo's Project and Timesheets",
    "description": """
A small API over Odoo's own Project and Timesheets for the Algharb frontend: projects for a customer
with a budget of hours and an hourly rate, tasks moved across stages (To do, In progress, Done), who
works on them and their deadlines, hours logged on tasks by employees (their cost from the employee's
hourly cost), and each project's figures: hours spent against the budget, cost of the time, amount
invoiced and time not yet invoiced. The time not yet invoiced becomes a draft customer invoice, one
line per task at the project's hourly rate, and those hours are then marked as invoiced.
Everything runs with Odoo's own Project and Timesheets rights.
""",
    "category": "Services/Project",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["hr_timesheet", "algharb_l10n_ma"],
    "data": [],
    "installable": True,
}
