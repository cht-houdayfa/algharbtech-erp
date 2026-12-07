"""Pure helpers for the subscription service (no Odoo imports, unit-tested on their own)."""
import calendar
import re
import unicodedata
from datetime import date

# The company's address is also its database name and its sub-domain: lowercase letters,
# digits and inner hyphens, 3 to 30 characters (DNS labels cannot hold underscores, so the
# template "algharb_template" can never be reached as a sub-domain).
SLUG = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$")
RESERVED = frozenset({
    "www", "app", "api", "admin", "control", "mail", "smtp", "imap", "ftp", "static", "assets", "cdn",
    "help", "support", "docs", "status", "blog", "test", "demo", "postgres", "template", "algharb",
    "algharbtech", "signup", "login", "pricing", "billing", "odoo",
})
ICE = re.compile(r"^\d{15}$")
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", re.I)
MIN_PASSWORD = 10


def suggest_slug(name):
    """'Souk Pro SARL' -> 'souk-pro'; Arabic-only names give '' (the user then types one)."""
    text = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\b(sarl|sa|sas|sarl au|sarlau|ste|societe)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text[:30].strip("-")


def slug_error(slug):
    """None when the address can be used, else an error code."""
    if not slug or not SLUG.match(slug):
        return "slug_format"
    if slug in RESERVED or "--" in slug:
        return "slug_reserved"
    return None


def signup_errors(values):
    """Checks a signup form; returns the list of error codes (empty when valid)."""
    errors = []
    if not (values.get("company") or "").strip():
        errors.append("company")
    if not ICE.match(values.get("ice") or ""):
        errors.append("ice")
    if not EMAIL.match(values.get("email") or ""):
        errors.append("email")
    if len(values.get("password") or "") < MIN_PASSWORD:
        errors.append("password")
    if not (values.get("contact") or "").strip():
        errors.append("contact")
    error = slug_error(values.get("slug"))
    if error:
        errors.append(error)
    return errors


def add_month(day):
    """Same day next month, clamped to the month's last day (31 Jan -> 28/29 Feb)."""
    year, month = (day.year + 1, 1) if day.month == 12 else (day.year, day.month + 1)
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))
