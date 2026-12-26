"""Order of the Moroccan school levels, to propose where each level moves up to. Tested without Odoo."""
import re
import unicodedata

# (code shown to the school when the level is missing, cycle), from the first year to the baccalaureate.
ORDER = (("PS", "preschool"), ("MS", "preschool"), ("GS", "preschool"),
         ("CP / 1AP", "primary"), ("CE1 / 2AP", "primary"), ("CE2 / 3AP", "primary"), ("CM1 / 4AP", "primary"),
         ("CM2 / 5AP", "primary"), ("6AP", "primary"),
         ("1AC", "middle"), ("2AC", "middle"), ("3AC", "middle"), ("TC", "high"), ("1BAC", "high"), ("2BAC", "high"))
FIRST = {"primary": 3, "middle": 9, "bac": 13}
YEARS = {"primary": 6, "middle": 3, "bac": 2}
CODES = {"PS": 0, "MS": 1, "GS": 2, "CP": 3, "CE1": 4, "CE2": 5, "CM1": 6, "CM2": 7, "TC": 12}

FRENCH_ORDINALS = (r"PREMIERE?|1ERE?", r"DEUXIEME|SECONDE|2E(?:ME)?|2ND", r"TROISIEME|3E(?:ME)?|3RD", r"QUATRIEME|4E(?:ME)?|4TH",
                   r"CINQUIEME|5E(?:ME)?|5TH", r"SIXIEME|6E(?:ME)?|6TH")
ARABIC_ORDINALS = ("اول", "ثان", "ثالث", "رابع", "خامس", "سادس")


def _plain(name):
    """Upper case, no accent, one space between words and between letters and digits: 'Cé 1-A' -> 'CE1 A'."""
    text = "".join(c for c in unicodedata.normalize("NFKD", str(name or "")) if not unicodedata.combining(c))
    text = re.sub(r"[ىي]", "ي", text.replace("ـ", ""))
    text = re.sub(r"[^\w]+|_", " ", text.upper()).strip()
    return re.sub(r"\b(CE|CM|CP) (?=\d\b)", r"\1", text)


def _ordinal(text):
    match = re.match(r"^(\d)\b|^(\d)(?=[A-Z]*\b)", text)
    if match:
        return int(match.group(1) or match.group(2))
    for n, pattern in enumerate(FRENCH_ORDINALS, 1):
        if re.search(rf"\b(?:{pattern})\b", text):
            return n
    for n, stem in enumerate(ARABIC_ORDINALS, 1):
        if re.search(rf"\b(?:ال)?{stem}(?:ي|ية|ة|ه)?\b", text):
            return n
    match = re.search(r"\b(\d)\b", text)
    return int(match.group(1)) if match else None


def level_rank(name, cycle=None):
    """Place of a level in ORDER from its name (CE1, 2AP, 1AC, TC Sciences, الثالثة إعدادي…), None if unknown."""
    text = _plain(name)
    match = re.match(r"^(PS|MS|GS|CP|CE1|CE2|CM1|CM2|TC)(?![A-Z]{4})[A-Z]{0,3}\b", text)
    if match and not (match.group(1) != "TC" and len(text.split()[0]) > len(match.group(1))):
        return CODES[match.group(1)]
    if re.search(r"\bTRONC COMMUN\b|\bCOMMON CORE\b|جذع", text):
        return 12
    for rank, pattern in enumerate((r"\bPETITE SECTION\b|\bالصغر[يه]\b", r"\bMOYENNE SECTION\b|\bالوسطي\b",
                                    r"\bGRANDE SECTION\b|\bالكبر[يه]\b")):
        if re.search(pattern, text):
            return rank
    if re.search(r"\d ?BAC|\bBAC\b|\bBACCALAUREAT|باك|بكالوريا", text):
        stage = "bac"
    elif re.search(r"\d ?(?:AC|ASC)\b|\b(?:AC|ASC)\b|COLLEGE|COLLEGIAL|اعدادي|MIDDLE", text):
        stage = "middle"
    elif re.search(r"\d ?(?:AP|AEP)\b|\b(?:AP|AEP)\b|PRIMAIRE|PRIMARY|ابتدا", text):
        stage = "primary"
    else:
        stage = cycle if cycle in ("primary", "middle") and re.search(r"ANNEE|YEAR|GRADE|سنة|مستوي", text) else None
    if not stage:
        return None
    number = _ordinal(text)
    return FIRST[stage] + number - 1 if number and number <= YEARS[stage] else None


def propose_next_levels(levels):
    """What each level not decided yet should move up to.

    levels: dicts with key, names (the level's name in each language), cycle, decided (next level or last level
    already set). Returns {key: (kind, value)}: ("next", key), ("last", None), ("missing", code) when the school
    does not have the level that follows but has higher ones, ("choose", None) when several levels follow (streams)
    and ("unknown", None) when the name is not a known level."""
    ranks = {}
    for level in levels:
        ranks[level["key"]] = next(
            (r for r in (level_rank(n, level.get("cycle")) for n in level["names"]) if r is not None), None)
    result = {}
    for level in levels:
        if level.get("decided"):
            continue
        rank = ranks[level["key"]]
        if rank is None:
            result[level["key"]] = ("unknown", None)
            continue
        after = [key for key, r in ranks.items() if r == rank + 1]
        if len(after) == 1:
            result[level["key"]] = ("next", after[0])
        elif after:
            result[level["key"]] = ("choose", None)
        elif any(r is not None and r > rank for r in ranks.values()):
            result[level["key"]] = ("missing", ORDER[rank + 1][0])
        else:
            result[level["key"]] = ("last", None)
    return result
