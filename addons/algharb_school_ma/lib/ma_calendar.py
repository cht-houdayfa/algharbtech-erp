"""Moroccan school calendar: public holidays and the Ministry's school breaks, to load into a school's calendar.

Fixed public holidays are known for any year. Religious holidays follow the Hijri calendar: their days below are
estimates until the Ministry of Habous announces the moon sighting, so they are loaded marked "to confirm". The
school breaks come from the Ministry of National Education's yearly decree (2026-2027: decree 047.26 of 3 July
2026); a year not listed here gets the public holidays only.
"""
from datetime import date

# key: (English, French, Arabic)
NAMES = {
    "new_year": ("New Year's Day", "Nouvel An", "رأس السنة الميلادية"),
    "manifesto": ("Independence Manifesto Day", "Manifeste de l'Indépendance", "ذكرى تقديم وثيقة الاستقلال"),
    "yennayer": ("Amazigh New Year", "Nouvel An amazigh", "رأس السنة الأمازيغية"),
    "labour": ("Labour Day", "Fête du Travail", "عيد الشغل"),
    "throne": ("Throne Day", "Fête du Trône", "عيد العرش"),
    "oued_eddahab": ("Oued Ed-Dahab Day", "Allégeance d'Oued Ed-Dahab", "ذكرى استرجاع إقليم وادي الذهب"),
    "revolution": ("Revolution of the King and the People", "Révolution du Roi et du Peuple", "ذكرى ثورة الملك والشعب"),
    "youth": ("Youth Day", "Fête de la Jeunesse", "عيد الشباب"),
    "unity": ("Unity Day", "Fête de l'Unité", "عيد الوحدة"),
    "green_march": ("Green March Day", "Marche Verte", "ذكرى المسيرة الخضراء"),
    "independence": ("Independence Day", "Fête de l'Indépendance", "عيد الاستقلال"),
    "eid_fitr": ("Eid al-Fitr", "Aïd al-Fitr", "عيد الفطر"),
    "eid_adha": ("Eid al-Adha", "Aïd al-Adha", "عيد الأضحى"),
    "hijri_new_year": ("Islamic New Year", "Nouvel An de l'Hégire", "فاتح محرم"),
    "mawlid": ("Prophet's Birthday", "Aïd al-Mawlid", "عيد المولد النبوي"),
    "break_1": ("First mid-term break", "Première vacance intermédiaire", "العطلة البينية الأولى"),
    "break_2": ("Second mid-term break", "Deuxième vacance intermédiaire", "العطلة البينية الثانية"),
    "mid_year": ("Mid-year break", "Vacances de mi-année", "عطلة منتصف السنة الدراسية"),
    "break_3": ("Third mid-term break", "Troisième vacance intermédiaire", "العطلة البينية الثالثة"),
    "break_4": ("Fourth mid-term break", "Quatrième vacance intermédiaire", "العطلة البينية الرابعة"),
}

# (key, month, day, first year it applies)
FIXED = [
    ("new_year", 1, 1, 1956), ("manifesto", 1, 11, 1956), ("yennayer", 1, 14, 2024), ("labour", 5, 1, 1956),
    ("throne", 7, 30, 2000), ("oued_eddahab", 8, 14, 1979), ("revolution", 8, 20, 1956), ("youth", 8, 21, 2000),
    ("unity", 10, 31, 2025), ("green_march", 11, 6, 1975), ("independence", 11, 18, 1956),
]

# Estimated religious holidays as schools close for them (the decree: 29 Ramadan to 2 Shawwal, 9 to 11 Dhu al-Hijja,
# 1 Muharram). (key, first day, last day)
RELIGIOUS = [
    ("eid_fitr", date(2027, 3, 9), date(2027, 3, 11)),
    ("eid_adha", date(2027, 5, 16), date(2027, 5, 18)),
    ("hijri_new_year", date(2027, 6, 6), date(2027, 6, 6)),
]

# School breaks by the calendar year the school year starts in. (key, first day, last day), Sunday to Sunday.
BREAKS = {
    2026: [
        ("break_1", date(2026, 10, 18), date(2026, 10, 25)),
        ("break_2", date(2026, 12, 6), date(2026, 12, 13)),
        ("mid_year", date(2027, 1, 24), date(2027, 1, 31)),
        ("break_3", date(2027, 3, 21), date(2027, 3, 28)),
        ("break_4", date(2027, 5, 9), date(2027, 5, 16)),
    ],
}


def official_calendar(start, end):
    """Days off between start and end (both dates): [{key, kind public|vacation, date_from, date_to, estimated}],
    by date. The school breaks are those of the school year starting in start's calendar year."""
    out = []
    for year in range(start.year, end.year + 1):
        for key, month, day, since in FIXED:
            d = date(year, month, day)
            if year >= since and start <= d <= end:
                out.append({"key": key, "kind": "public", "date_from": d, "date_to": d, "estimated": False})
    for key, first, last in RELIGIOUS:
        if first <= end and last >= start:
            out.append({"key": key, "kind": "public", "date_from": first, "date_to": last, "estimated": True})
    for key, first, last in BREAKS.get(start.year, []):
        if first <= end and last >= start:
            out.append({"key": key, "kind": "vacation", "date_from": first, "date_to": last, "estimated": False})
    return sorted(out, key=lambda r: (r["date_from"], r["key"]))


def has_breaks(start):
    """Whether the Ministry's breaks of the school year starting at start are known here."""
    return start.year in BREAKS
