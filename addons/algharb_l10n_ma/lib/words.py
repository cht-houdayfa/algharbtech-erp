"""Invoice total in words, in Arabic, French and English.

Odoo's own wording (res.currency.amount_to_text) leaves Moroccan invoices with "Sept Mille ... Dirham
et Onze Centimes" in French and untranslated sub-units in Arabic. This module writes the usual form,
"sept mille neuf cent cinquante-huit dirhams et onze centimes", with the currency names that Moroccan
invoices use. Currencies it does not know keep the labels Odoo gives (``fallback``).

num2words is one of Odoo's own requirements; it is passed in so that this module stays importable
without Odoo.
"""

# code -> lang -> (singular, plural[, arabic dual]) for the unit, then the same for the sub-unit.
UNITS = {
    "MAD": {
        "fr": (("dirham", "dirhams"), ("centime", "centimes")),
        "en": (("dirham", "dirhams"), ("centime", "centimes")),
        "ar": (("درهم", "دراهم", "درهمان"), ("سنتيم", "سنتيمات", "سنتيمان")),
    },
    "EUR": {
        "fr": (("euro", "euros"), ("centime", "centimes")),
        "en": (("euro", "euros"), ("cent", "cents")),
        "ar": (("يورو", "يورو", "يوروان"), ("سنت", "سنتات", "سنتان")),
    },
    "USD": {
        "fr": (("dollar", "dollars"), ("cent", "cents")),
        "en": (("dollar", "dollars"), ("cent", "cents")),
        "ar": (("دولار", "دولارات", "دولاران"), ("سنت", "سنتات", "سنتان")),
    },
}

SCALE_WORDS_FR = ("million", "millions", "milliard", "milliards")


def lang_code(odoo_lang):
    """'ar_001' -> 'ar', 'fr_FR' -> 'fr', 'en_US' -> 'en'; None for other languages."""
    code = (odoo_lang or "").split("_")[0].lower()
    return code if code in ("ar", "fr", "en") else None


def split_amount(amount):
    """Whole units and hundredths, rounded half up: 7958.105 -> (7958, 11)."""
    cents = int(round(abs(amount) * 100 + 1e-6))
    return cents // 100, cents % 100


def _noun_fr_en(n, forms, lang, words):
    singular, plural = forms[0], forms[1]
    noun = singular if n == 1 else plural
    if lang == "fr" and n and words.split(" ")[-1] in SCALE_WORDS_FR:
        return f"{words} de {noun}"  # "un million de dirhams"
    return f"{words} {noun}"


def _noun_ar(n, forms, words):
    singular, plural = forms[0], forms[1]
    dual = forms[2] if len(forms) > 2 else singular
    if n == 1:
        return f"{singular} واحد"
    if n == 2:
        return dual
    if 3 <= n % 100 <= 10:
        return f"{words} {plural}"
    return f"{words} {singular}"


def amount_in_words(amount, code, odoo_lang, num2words, fallback=None):
    """The amount in words, or None when the language is not Arabic, French or English.

    ``fallback`` is (unit, sub-unit) for currencies missing from UNITS (Odoo's labels).
    """
    lang = lang_code(odoo_lang)
    if not lang:
        return None
    units = UNITS.get(code, {}).get(lang)
    if not units:
        unit, sub = fallback or (code, "")
        units = ((unit, unit, unit), (sub, sub, sub))
    whole, cents = split_amount(amount)

    def say(n, forms):
        words = num2words(n, lang=lang).replace(",", "")  # English: "one thousand, two hundred"
        if lang == "ar":
            return _noun_ar(n, forms, words)
        return _noun_fr_en(n, forms, lang, words)

    text = say(whole, units[0])
    if cents:
        joiner = {"ar": " و", "fr": " et ", "en": " and "}[lang]
        text += joiner + say(cents, units[1])
    return text
