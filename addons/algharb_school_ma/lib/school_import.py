"""Reading a school's lists from Excel or CSV: pupils and families, teachers, subjects, the timetable.

Pure helpers, tested on their own. Columns are recognised by their header in Arabic, French or English, in any
order (the downloadable templates' labels are among the accepted ones). Each row gets normalised values and a list
of error codes that the frontend shows in the user's language.
"""
import csv
import datetime
import io
import re
import unicodedata

from .guardians import RELATION_WORDS, normalize_cin
from .school import normalize_massar, normalize_phone, parse_time, valid_massar

MAX_ROWS = 5000
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", re.I)


def norm(text):
    """Header and word comparison: lower case, no accents, no punctuation, single spaces (Arabic kept)."""
    text = unicodedata.normalize("NFKD", str(text or "")).lower()
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ـ", "").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    text = re.sub(r"[\s_\-./()*:'’`°º#%]+", " ", text)
    return text.strip()


STUDENT_FIELDS = {
    "name": ["pupil name", "pupil", "student", "student name", "name", "full name", "nom de l eleve", "eleve", "nom",
             "nom et prenom", "nom complet", "اسم التلميذ", "التلميذ", "الاسم", "الاسم الكامل", "اسم التلميذة"],
    "name_latin": ["name in latin letters", "latin name", "nom en lettres latines", "nom latin", "الاسم بالحروف اللاتينية"],
    "massar": ["massar code", "massar", "massar id", "code massar", "cne", "رمز مسار", "رقم مسار", "مسار"],
    "birth_date": ["date of birth", "birth date", "birthday", "date de naissance", "ne le", "تاريخ الازدياد", "تاريخ الميلاد"],
    "gender": ["gender", "sex", "sexe", "genre", "الجنس", "النوع"],
    "class": ["class", "classe", "groupe", "القسم", "الفصل"],
    "guardian": ["guardian", "guardian name", "parent", "parent tuteur", "tuteur", "nom du parent", "famille", "family",
                 "ولي الامر", "اسم ولي الامر", "الولي", "الاسرة"],
    "guardian_phone": ["guardian s phone", "guardian phone", "parent phone", "phone", "telephone du parent", "telephone",
                       "gsm", "هاتف ولي الامر", "الهاتف"],
    "guardian_email": ["guardian s email", "guardian email", "parent email", "email", "e mail du parent", "e mail",
                       "courriel", "بريد ولي الامر", "البريد الالكتروني"],
    "guardian_lang": ["family language", "language", "langue de la famille", "langue", "لغة الاسرة", "اللغة"],
    "guardian_relation": ["guardian s relation", "relation", "lien de parente", "lien", "qualite", "صفة ولي الامر", "صفة الولي", "الصفة"],
    "guardian_cin": ["guardian s id card cin", "guardian cin", "cin", "cin du parent", "cnie", "رقم بطاقة ولي الامر", "بطاقة ولي الامر", "رقم البطاقة الوطنية"],
    "guardian2": ["second guardian", "second parent", "deuxieme parent", "2e parent", "ولي الامر الثاني", "الولي الثاني"],
    "guardian2_relation": ["second guardian s relation", "lien du deuxieme parent", "lien du 2e parent", "صفة الولي الثاني", "صفة ولي الامر الثاني"],
    "guardian2_phone": ["second guardian s phone", "telephone du deuxieme parent", "telephone du 2e parent", "هاتف الولي الثاني", "هاتف ولي الامر الثاني"],
    "transport": ["school bus", "bus", "transport", "transport scolaire", "النقل", "النقل المدرسي", "الحافلة"],
    "canteen": ["canteen", "cantine", "restauration", "المطعم", "المطعم المدرسي"],
    "scholarship": ["scholarship", "scholarship %", "bourse", "bourse %", "reduction", "المنحة", "المنحة %", "التخفيض"],
}
TEACHER_FIELDS = {
    "name": ["teacher name", "teacher", "name", "nom de l enseignant", "enseignant", "professeur", "nom",
             "اسم الاستاذ", "الاستاذ", "الاسم"],
    "email": ["email", "e mail", "courriel", "البريد الالكتروني", "البريد"],
    "phone": ["phone", "mobile", "telephone", "gsm", "الهاتف"],
    "specialty": ["subjects taught", "specialty", "matieres enseignees", "matiere", "specialite", "المواد المدرسة", "التخصص"],
    "weekly_hours": ["hours per week", "weekly hours", "heures par semaine", "horaire hebdomadaire",
                     "عدد الساعات الاسبوعية", "الساعات الاسبوعية"],
}
SUBJECT_FIELDS = {
    "level": ["level", "niveau", "المستوى"],
    "name": ["subject", "subject name", "matiere", "discipline", "المادة", "اسم المادة"],
    "coefficient": ["coefficient", "coef", "weight", "المعامل"],
    "order": ["order", "ordre", "sequence", "الترتيب"],
}
TIMETABLE_FIELDS = {
    "class": STUDENT_FIELDS["class"],
    "day": ["day", "weekday", "jour", "اليوم"],
    "start": ["start", "from", "debut", "de", "heure de debut", "البداية", "من", "ساعة البداية"],
    "end": ["end", "to", "fin", "a", "heure de fin", "النهاية", "الى", "ساعة النهاية"],
    "subject": ["subject", "matiere", "المادة"],
    "teacher": ["teacher", "enseignant", "professeur", "الاستاذ"],
    "room": ["room", "salle", "القاعة"],
}
COMPETENCY_FIELDS = {
    "level": SUBJECT_FIELDS["level"],
    "subject": ["subject", "matiere", "discipline", "المادة"],
    "term": ["term", "semester", "semestre", "trimestre", "الاسدس", "الأسدس", "الدورة"],
    "code": ["code", "competency code", "code competence", "الرمز", "رمز الكفاية"],
    "name_ar": ["competency arabic", "competency (arabic)", "name arabic", "competence arabe", "competence (arabe)", "الكفاية بالعربية", "الكفاية (بالعربية)"],
    "name_fr": ["competency french", "competency (french)", "name french", "competence francais", "competence (francais)", "competence", "الكفاية بالفرنسية", "الكفاية (بالفرنسية)"],
    "name_en": ["competency english", "competency (english)", "name english", "competency", "competence anglais", "competence (anglais)", "الكفاية بالانجليزية", "الكفاية (بالانجليزية)"],
}
KINDS = {"students": STUDENT_FIELDS, "teachers": TEACHER_FIELDS, "subjects": SUBJECT_FIELDS, "timetable": TIMETABLE_FIELDS,
         "competencies": COMPETENCY_FIELDS}
REQUIRED = {"students": ["name", "guardian"], "teachers": ["name"], "subjects": ["level", "name"],
            "timetable": ["class", "day", "start", "end", "subject"], "competencies": ["level", "subject", "term", "code"]}

DAY_WORDS = {
    "0": ["monday", "mon", "lundi", "lun", "الاثنين", "الإثنين", "اثنين", "1"],
    "1": ["tuesday", "tue", "mardi", "mar", "الثلاثاء", "ثلاثاء", "2"],
    "2": ["wednesday", "wed", "mercredi", "mer", "الاربعاء", "الأربعاء", "اربعاء", "3"],
    "3": ["thursday", "thu", "jeudi", "jeu", "الخميس", "خميس", "4"],
    "4": ["friday", "fri", "vendredi", "ven", "الجمعة", "جمعة", "5"],
    "5": ["saturday", "sat", "samedi", "sam", "السبت", "سبت", "6"],
}
GENDER_WORDS = {"female": ["female", "f", "girl", "fille", "feminin", "femme", "انثى", "أنثى", "بنت", "فتاة"],
                "male": ["male", "m", "boy", "garcon", "masculin", "homme", "h", "ذكر", "ولد"]}
LANG_WORDS = {"ar": ["ar", "arabic", "arabe", "عربية", "العربية", "عربي"], "fr": ["fr", "french", "francais", "فرنسية", "الفرنسية"],
              "en": ["en", "english", "anglais", "انجليزية", "الانجليزية"]}
YES = {"yes", "y", "oui", "o", "true", "1", "x", "نعم"}
NO = {"no", "n", "non", "false", "0", "لا"}


def _lookup(words):
    return {norm(w): key for key, values in words.items() for w in values}


DAYS, GENDERS, LANGS = _lookup(DAY_WORDS), _lookup(GENDER_WORDS), _lookup(LANG_WORDS)
GUARDIAN_RELATIONS = _lookup(RELATION_WORDS)


# ------------------------------------------------------------------ reading files
def _cell(value):
    if value is None:
        return ""
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, datetime.time):
        return value.strftime("%H:%M")
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def read_table(filename, data):
    """Rows of text cells from an .xlsx or .csv file (first sheet; delimiter ; , or tab guessed)."""
    name = (filename or "").lower()
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook  # Odoo ships it
        try:
            book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except Exception as exc:  # corrupt or not really Excel
            raise ValueError("file_unreadable") from exc
        rows = [[_cell(v) for v in row] for row in book.worksheets[0].iter_rows(values_only=True)]
        book.close()
    elif name.endswith((".csv", ".txt")):
        for encoding in ("utf-8-sig", "cp1256", "cp1252"):
            try:
                text = data.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError("file_unreadable")
        delimiter = max([";", ",", "\t"], key=text[:4096].count)
        rows = [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter)]
    else:
        raise ValueError("file_type")
    rows = [row for row in rows if any(c for c in row)]
    if not rows:
        raise ValueError("empty")
    if len(rows) > MAX_ROWS + 1:
        raise ValueError("too_many_rows")
    return rows


def map_headers(header, kind):
    """{column index: field}, the headers not understood, and the required fields missing."""
    aliases = {norm(alias): field for field, names in KINDS[kind].items() for alias in names}
    columns, unknown = {}, []
    for index, title in enumerate(header):
        field = aliases.get(norm(title))
        if field and field not in columns.values():
            columns[index] = field
        elif str(title).strip():
            unknown.append(str(title).strip())
    missing = [f for f in REQUIRED[kind] if f not in columns.values()]
    return columns, unknown, missing


# ------------------------------------------------------------------ values
def number(text):
    """'1 234,50' / '12.5' / '' -> float or None; ValueError when not a number."""
    text = re.sub(r"[\s  %]", "", str(text or ""))
    if not text:
        return None
    if "," in text and "." in text:
        text = text.replace(",", "") if text.rfind(".") > text.rfind(",") else text.replace(".", "").replace(",", ".")
    elif "," in text:
        text = text.replace(",", ".")
    return float(text)


def date_value(text):
    """'2018-03-05', '05/03/2018', '5-3-2018' -> '2018-03-05'; None when empty; ValueError otherwise."""
    text = (text or "").strip()
    if not text:
        return None
    text = text[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", text) else text
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y"):
        try:
            return datetime.datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    raise ValueError("date")


def yes_no(text):
    """True / False, or None when empty; ValueError when it is neither."""
    word = norm(text)
    if not word:
        return None
    if word in YES:
        return True
    if word in NO:
        return False
    raise ValueError("yesno")


def weekday(text):
    """'Monday', 'lundi', 'الاثنين', '1' (= Monday) -> '0'..'5'; None when not a school day."""
    return DAYS.get(norm(text))


def _rows(rows, kind):
    columns, unknown, missing = map_headers(rows[0], kind)
    out = []
    for line, row in enumerate(rows[1:], start=2):
        raw = {field: (row[i] if i < len(row) else "").strip() for i, field in columns.items()}
        out.append({"line": line, "raw": raw, "values": {}, "errors": []})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": out}


def _text(row, field, limit=120):
    return row["raw"].get(field, "")[:limit]


def _set(row, field, convert, code):
    """Converts a raw cell, recording `code` when it does not fit."""
    value = row["raw"].get(field, "")
    if not value:
        row["values"][field] = None
        return
    try:
        result = convert(value)
    except ValueError:
        result = None
    if result is None:
        row["errors"].append(code)
    row["values"][field] = result


def parse_students(rows):
    parsed = _rows(rows, "students")
    for row in parsed["rows"]:
        v = row["values"]
        for field in ("name", "name_latin", "class", "guardian", "guardian2"):
            v[field] = _text(row, field)
        if not v["name"]:
            row["errors"].append("name")
        if not v["guardian"]:
            row["errors"].append("guardian")
        massar = normalize_massar(_text(row, "massar", 20)) if _text(row, "massar") else ""
        if massar and not valid_massar(massar):
            row["errors"].append("massar")
        v["massar"] = massar
        _set(row, "birth_date", date_value, "date")
        _set(row, "gender", lambda t: GENDERS.get(norm(t)), "gender")
        _set(row, "guardian_lang", lambda t: LANGS.get(norm(t)), "lang")
        _set(row, "guardian_phone", normalize_phone, "phone")
        _set(row, "guardian2_phone", normalize_phone, "phone")
        for field in ("guardian_relation", "guardian2_relation"):
            _set(row, field, lambda t: GUARDIAN_RELATIONS.get(norm(t)), "relation")
        _set(row, "guardian_cin", normalize_cin, "cin")
        email = _text(row, "guardian_email").lower()
        if email and not EMAIL.match(email):
            row["errors"].append("email")
        v["guardian_email"] = email
        for field in ("transport", "canteen"):
            try:
                v[field] = yes_no(row["raw"].get(field))
            except ValueError:
                v[field] = None
                row["errors"].append("yesno")
        _set(row, "scholarship", lambda t: (lambda n: n if n is not None and 0 <= n <= 100 else None)(number(t)), "percent")
    return parsed


def parse_teachers(rows):
    parsed = _rows(rows, "teachers")
    for row in parsed["rows"]:
        v = row["values"]
        v["name"] = _text(row, "name")
        v["specialty"] = _text(row, "specialty")
        if not v["name"]:
            row["errors"].append("name")
        email = _text(row, "email").lower()
        if email and not EMAIL.match(email):
            row["errors"].append("email")
        v["email"] = email
        _set(row, "phone", normalize_phone, "phone")
        _set(row, "weekly_hours", lambda t: (lambda n: n if n is not None and 0 <= n <= 60 else None)(number(t)), "hours")
    return parsed


def parse_subjects(rows):
    parsed = _rows(rows, "subjects")
    for row in parsed["rows"]:
        v = row["values"]
        v["level"], v["name"] = _text(row, "level"), _text(row, "name")
        if not v["level"]:
            row["errors"].append("level")
        if not v["name"]:
            row["errors"].append("subject")
        _set(row, "coefficient", lambda t: (lambda n: n if n is not None and 0 < n <= 20 else None)(number(t)), "coefficient")
        _set(row, "order", lambda t: (lambda n: int(n) if n is not None and 0 <= n <= 999 else None)(number(t)), "number")
    return parsed


def parse_timetable(rows):
    parsed = _rows(rows, "timetable")
    for row in parsed["rows"]:
        v = row["values"]
        for field in ("class", "subject", "teacher", "room"):
            v[field] = _text(row, field)
        if not v["class"]:
            row["errors"].append("class")
        if not v["subject"]:
            row["errors"].append("subject")
        v["day"] = weekday(_text(row, "day"))
        if v["day"] is None:
            row["errors"].append("day")
        start, end = parse_time(_text(row, "start")), parse_time(_text(row, "end"))
        if start is None or end is None or end <= start:
            row["errors"].append("time")
        v["start"], v["end"] = _text(row, "start"), _text(row, "end")
        v["start_h"], v["end_h"] = start, end
    return parsed


TERM_WORDS = {"1": ["1", "first", "first term", "s1", "premier", "premier semestre", "1er semestre", "semestre 1", "الاسدس الاول", "الأسدس الأول", "الاول", "الأول"],
              "2": ["2", "second", "second term", "s2", "deuxieme", "deuxieme semestre", "2e semestre", "semestre 2", "الاسدس الثاني", "الأسدس الثاني", "الثاني"]}


def term(text):
    key = norm(text)
    for value, words in TERM_WORDS.items():
        if key in {norm(w) for w in words}:
            return value
    return None


def parse_competencies(rows):
    parsed = _rows(rows, "competencies")
    for row in parsed["rows"]:
        v = row["values"]
        for field in ("level", "subject"):
            v[field] = _text(row, field)
            if not v[field]:
                row["errors"].append(field)
        v["code"] = _text(row, "code", 12)
        if not v["code"]:
            row["errors"].append("code")
        v["term"] = term(_text(row, "term"))
        if v["term"] is None:
            row["errors"].append("term")
        names = {lang: _text(row, "name_" + lang, 160) for lang in ("ar", "fr", "en")}
        v["names"] = {k: n for k, n in names.items() if n}
        v["name"] = next(iter(v["names"].values()), "")
        if not v["names"]:
            row["errors"].append("competency")
    return parsed


PARSERS = {"students": parse_students, "teachers": parse_teachers, "subjects": parse_subjects, "timetable": parse_timetable,
           "competencies": parse_competencies}


def parse(kind, filename, data):
    if kind not in PARSERS:
        raise ValueError("kind")
    parsed = PARSERS[kind](read_table(filename, data))
    for row in parsed["rows"]:
        row.pop("raw")
    return parsed
