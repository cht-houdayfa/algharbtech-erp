"""Who the guardians of a pupil are and in whose name the family is billed. Pure, so it is tested without Odoo."""
import re

# Those legally responsible for a pupil (law 59.21, art. 7): father or mother, testamentary or court-appointed
# guardian, kafil.
RELATIONS = [("father", "Father"), ("mother", "Mother"), ("tutor", "Testamentary or Court-Appointed Guardian"),
             ("kafil", "Kafil"), ("other", "Other")]
RELATION_WORDS = {
    "father": ["father", "dad", "pere", "papa", "الاب", "اب", "الوالد", "والد"],
    "mother": ["mother", "mum", "mom", "mere", "maman", "الام", "ام", "الوالدة", "والدة"],
    "tutor": ["guardian", "legal guardian", "testamentary or court appointed guardian", "tuteur", "tutrice", "tuteur legal",
              "tuteur testamentaire ou datif", "الوصي", "وصي", "المقدم", "مقدم", "وصي او مقدم", "الوصي او المقدم"],
    "kafil": ["kafil", "kafala", "الكافل", "كافل", "الكافلة", "كافلة"],
    "other": ["other", "autre", "غير ذلك", "اخر"],
}
PAYERS = [("guardian", "The Guardian"), ("second", "The Second Guardian"), ("other", "Another Person")]


def normalize_cin(value):
    """An identity document's number: '' when empty, upper case without spaces, None when it cannot be one.
    Not only the Moroccan card (two letters and six digits): a guardian may have a residence card or a passport."""
    text = re.sub(r"[\s.\-]", "", str(value or "")).upper()
    if not text:
        return ""
    return text if re.fullmatch(r"(?=.*\d)[A-Z0-9]{4,20}", text) else None
