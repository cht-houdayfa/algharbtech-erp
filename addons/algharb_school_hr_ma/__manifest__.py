{
    "name": "Algharb - School staff",
    "version": "19.0.0.2.0",
    "summary": "A school's drivers, attendants and teachers are employees, with their file and pay",
    "description": """
One record per member of the school's staff. A bus's driver and attendant are picked from the employees (their name
and phone follow the employee's file, and their crew account follows the bus); each teacher has an employee file.
The school's director manages the files and the payroll; the secretary only sees names, jobs and phones.
Teachers paid by the hour: the month's hours come from the timetable (without closed days and absences, with
substitutions), the director corrects and approves them; a salaried teacher's amount goes to their payslip, an
outside teacher gets a printable fee statement with the withholding rate the school sets.
""",
    "category": "Education",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_school_ma", "algharb_payroll_ma"],
    "data": ["security/security.xml", "security/ir.model.access.csv", "report/teacher_fees.xml"],
    "post_init_hook": "_algharb_link_staff",
    "installable": True,
}
