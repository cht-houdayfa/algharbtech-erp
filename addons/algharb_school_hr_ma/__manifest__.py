{
    "name": "Algharb - School staff",
    "version": "19.0.0.1.0",
    "summary": "A school's drivers, attendants and teachers are employees, with their file and pay",
    "description": """
One record per member of the school's staff. A bus's driver and attendant are picked from the employees (their name
and phone follow the employee's file, and their crew account follows the bus); each teacher has an employee file.
The school's director manages the files and the payroll; the secretary only sees names, jobs and phones.
""",
    "category": "Education",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_school_ma", "algharb_payroll_ma"],
    "data": ["security/security.xml"],
    "post_init_hook": "_algharb_link_staff",
    "installable": True,
}
