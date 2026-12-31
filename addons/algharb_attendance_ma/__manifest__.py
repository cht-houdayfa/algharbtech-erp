{
    "name": "Algharb - Attendance",
    "version": "19.0.1.1.0",
    "summary": "Clock-in records from devices, files and phones inside the company's site; daily and monthly sheets",
    "category": "Human Resources/Attendances",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    # algharb_frontend_auth: the phone clock-in accounts (invitation link, frontend area).
    "depends": ["hr", "algharb_frontend_auth"],
    "data": [
        "security/security.xml",
        "security/ir.model.access.csv",
        "data/attendance_data.xml",
        "views/attendance_views.xml",
    ],
    "installable": True,
}
