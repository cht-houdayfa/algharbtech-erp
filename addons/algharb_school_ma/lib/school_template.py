"""The Excel templates of the school's lists: the columns in the user's language, a note on each header, drop-down
lists for the fixed choices and for the school's own classes, levels, subjects, teachers and rooms, text cells where
Excel would spoil the value (phone numbers' leading 0, Massar codes, dates, times), and a sheet explaining each
column. Pure (xlsxwriter, an Odoo requirement), so it is tested without Odoo; every word offered in a drop-down is
one the reader understands."""
import io
import re

from .school_import import REQUIRED

# Fixed choices shown in drop-downs, in the template's language.
CHOICES = {
    "ar": {"gender": ["أنثى", "ذكر"], "lang": ["العربية", "الفرنسية", "الانجليزية"], "yesno": ["نعم", "لا"],
           "day": ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
           "term": ["الأسدس الأول", "الأسدس الثاني"],
           "relation": ["الأب", "الأم", "وصي أو مقدم", "كافل", "غير ذلك"]},
    "fr": {"gender": ["Fille", "Garçon"], "lang": ["Arabe", "Français", "Anglais"], "yesno": ["Oui", "Non"],
           "day": ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
           "term": ["1er semestre", "2e semestre"],
           "relation": ["Père", "Mère", "Tuteur légal", "Kafil", "Autre"]},
    "en": {"gender": ["Girl", "Boy"], "lang": ["Arabic", "French", "English"], "yesno": ["Yes", "No"],
           "day": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
           "term": ["First term", "Second term"],
           "relation": ["Father", "Mother", "Legal guardian", "Kafil", "Other"]},
}
# The drop-down of each column: a fixed choice, or one of the school's lists (given by the caller).
FIELD_LISTS = {
    "students": {"gender": "gender", "class": "classes", "guardian_lang": "lang", "guardian_relation": "relation",
                 "guardian2_relation": "relation", "transport": "yesno", "canteen": "yesno"},
    "teachers": {},
    "subjects": {"level": "levels", "name": "subjects"},
    "timetable": {"class": "classes", "day": "day", "subject": "subjects", "teacher": "teachers", "room": "rooms"},
    "competencies": {"level": "levels", "subject": "subjects", "term": "term"},
}
# Kept as typed: Excel would drop a phone's leading 0, turn 08:30 into a fraction of a day or swap day and month.
TEXT_FIELDS = {"massar", "birth_date", "guardian_phone", "guardian_cin", "guardian2_phone", "phone", "start", "end", "code"}
# Lists a user cannot go outside of without a mistake; the others only warn (a new room, a teacher's other name).
STRICT = {"gender", "lang", "relation", "yesno", "day", "term"}
ROWS = 1000
SCHOOL_LISTS = ("classes", "levels", "subjects", "teachers", "rooms")


def language(code):
    code = (code or "").lower()[:2]
    return code if code in CHOICES else "en"


def _sheet_name(text, fallback):
    text = re.sub(r"[\[\]:*?/\\']", " ", str(text or "")).strip()[:31]
    return text or fallback


def build(kind, lang, columns, help_texts=None, titles=None, lists=None):
    """The .xlsx template as bytes.

    columns: {field: header} in the order of the sheet (the frontend's dictionary, which the reader understands);
    help_texts: {field: explanation}; titles: {"data", "help", "column", "required", "list"} sheet and header names;
    lists: the school's own names {"classes": [...], "levels": [...], ...}."""
    import xlsxwriter  # Odoo ships it

    if kind not in FIELD_LISTS:
        raise ValueError("kind")
    lang = language(lang)
    help_texts, titles, lists = help_texts or {}, titles or {}, lists or {}
    out = io.BytesIO()
    book = xlsxwriter.Workbook(out, {"in_memory": True})
    rtl = lang == "ar"
    head = book.add_format({"bold": True, "bg_color": "#E8EEF7", "border": 1, "text_wrap": True, "valign": "vcenter"})
    head_required = book.add_format({"bold": True, "bg_color": "#FCE8C3", "border": 1, "text_wrap": True,
                                     "valign": "vcenter"})
    text = book.add_format({"num_format": "@"})
    wrap = book.add_format({"text_wrap": True, "valign": "top"})
    bold = book.add_format({"bold": True, "valign": "top"})

    data = book.add_worksheet(_sheet_name(titles.get("data"), "Data"))
    guide = book.add_worksheet(_sheet_name(titles.get("help"), "Help"))
    hidden = book.add_worksheet("lists")
    for sheet in (data, guide):
        if rtl:
            sheet.right_to_left()

    # The drop-down lists, one per column of the hidden sheet.
    ranges = {}
    sources = {**CHOICES[lang], **{name: list(dict.fromkeys(v for v in lists.get(name) or [] if v))
                                   for name in SCHOOL_LISTS}}
    for col, (name, values) in enumerate(sources.items()):
        if not values:
            continue
        hidden.write(0, col, name)
        for row, value in enumerate(values[:ROWS], start=1):
            hidden.write_string(row, col, str(value)[:255])
        letter = xlsxwriter.utility.xl_col_to_name(col)
        ranges[name] = "=lists!$%s$2:$%s$%d" % (letter, letter, min(len(values), ROWS) + 1)
    hidden.hide()

    required = set(REQUIRED[kind])
    data.freeze_panes(1, 0)
    data.set_row(0, 32)
    for col, (field, header) in enumerate(columns.items()):
        data.write_string(0, col, str(header), head_required if field in required else head)
        width = max(14, min(40, len(str(header)) + 4))
        data.set_column(col, col, width, text if field in TEXT_FIELDS else None)
        if help_texts.get(field):
            data.write_comment(0, col, str(help_texts[field]), {"x_scale": 2, "y_scale": 1.2})
        source = FIELD_LISTS[kind].get(field)
        if source in ranges:
            data.data_validation(1, col, ROWS, col, {
                "validate": "list", "source": ranges[source],
                "error_type": "stop" if source in STRICT else "warning",
                "input_title": str(header)[:32], "input_message": str(help_texts.get(field) or "")[:255],
            })

    guide.set_column(0, 0, 28)
    guide.set_column(1, 1, 12)
    guide.set_column(2, 2, 80)
    guide.write_string(0, 0, str(titles.get("column") or "Column"), head)
    guide.write_string(0, 1, str(titles.get("required") or "Required"), head)
    guide.write_string(0, 2, str(titles.get("help") or "Help"), head)
    yes = CHOICES[lang]["yesno"][0]
    for row, (field, header) in enumerate(columns.items(), start=1):
        guide.write_string(row, 0, str(header), bold)
        guide.write_string(row, 1, yes if field in required else "", wrap)
        source = FIELD_LISTS[kind].get(field)
        note = str(help_texts.get(field) or "")
        if source in CHOICES[lang]:
            note = (note + " — " if note else "") + " / ".join(CHOICES[lang][source])
        guide.write_string(row, 2, note, wrap)
    data.activate()
    book.close()
    return out.getvalue()
