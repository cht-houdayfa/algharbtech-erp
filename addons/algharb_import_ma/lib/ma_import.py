"""Reading a company's own lists (contacts, products) from Excel or CSV: pure helpers, tested on their own.

Columns are recognised by their header in Arabic, French or English, in any order. Each row gets
normalised values and a list of error codes the frontend shows in the user's language.
"""
import csv
import io
import re
import unicodedata

MAX_ROWS = 5000
ICE = re.compile(r"^\d{15}$")
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$", re.I)


def norm(text):
    """Header comparison: lower case, no accents, no punctuation, single spaces (Arabic kept)."""
    text = unicodedata.normalize("NFKD", str(text or "")).lower()
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ـ", "")  # tatweel
    text = re.sub(r"[\s_\-./()*:'’`]+", " ", text)
    return text.strip()


# canonical field -> accepted headers (the frontend's template labels are among them)
CONTACT_FIELDS = {
    "name": ["name", "company name", "nom", "raison sociale", "nom ou raison sociale", "الاسم", "اسم", "الاسم أو اسم الشركة", "اسم الشركة"],
    "role": ["role", "type", "customer or supplier", "client ou fournisseur", "nature", "النوع", "عميل أو مورد", "الصفة"],
    "ice": ["ice", "identifiant commun de l entreprise", "التعريف الموحد للمقاولة", "التعريف الموحد"],
    "if": ["if", "tax id", "identifiant fiscal", "التعريف الضريبي"],
    "rc": ["rc", "trade register", "registre de commerce", "السجل التجاري"],
    "email": ["email", "e mail", "mail", "courriel", "البريد الإلكتروني", "البريد"],
    "phone": ["phone", "telephone", "tel", "mobile", "الهاتف"],
    "street": ["address", "street", "adresse", "rue", "العنوان"],
    "city": ["city", "ville", "المدينة"],
    "zip": ["zip", "postal code", "code postal", "الرمز البريدي"],
    "country": ["country", "pays", "البلد", "الدولة"],
    "company": ["is a company", "company", "societe", "personne morale", "شركة", "شخص معنوي"],
}
PRODUCT_FIELDS = {
    "name": ["name", "product", "product name", "designation", "nom", "produit", "libelle", "الاسم", "المنتج", "اسم المنتج"],
    "code": ["reference", "internal reference", "code", "ref", "المرجع", "الرمز"],
    "barcode": ["barcode", "ean", "code barre", "code barres", "code à barres", "الباركود", "الرمز الشريطي"],
    "kind": ["type", "kind", "goods or service", "bien ou service", "نوع", "النوع", "سلعة أو خدمة"],
    "price": ["sale price", "price", "prix de vente", "prix", "prix ht", "ثمن البيع", "الثمن"],
    "cost": ["cost", "purchase price", "cout", "prix d achat", "prix de revient", "ثمن الشراء", "التكلفة"],
    "vat": ["vat", "vat rate", "tva", "taux de tva", "الضريبة على القيمة المضافة", "نسبة الضريبة على القيمة المضافة",
            "نسبة الضريبة", "الضريبة"],
    "qty": ["quantity", "quantity on hand", "stock", "quantite", "quantite en stock", "الكمية", "الكمية في المخزون"],
}
KINDS = {"contacts": CONTACT_FIELDS, "products": PRODUCT_FIELDS}
# a row needs one way to be identified: its name, or a key that can match an existing record
# (rows without a name can only update; the import reports them when nothing matches)
IDENTIFIERS = {"contacts": ["name", "ice"], "products": ["name", "code", "barcode"]}

ROLE_WORDS = {
    "customer": ["customer", "client", "cliente", "عميل", "زبون"],
    "supplier": ["supplier", "vendor", "fournisseur", "مورد", "ممون"],
    "both": ["both", "les deux", "client et fournisseur", "customer and supplier", "الاثنان", "عميل ومورد"],
}
KIND_WORDS = {
    "goods": ["goods", "product", "stockable", "bien", "produit", "marchandise", "article", "سلعة", "منتج", "بضاعة"],
    "service": ["service", "prestation", "خدمة"],
}
YES = {"yes", "y", "oui", "o", "true", "1", "x", "نعم"}
NO = {"no", "n", "non", "false", "0", "لا"}
EXEMPT = {"exempt", "exonere", "exoneree", "exo", "معفى", "معفاة"}


def _lookup(words):
    return {norm(w): key for key, values in words.items() for w in values}


ROLES, PRODUCT_KINDS = _lookup(ROLE_WORDS), _lookup(KIND_WORDS)


# ------------------------------------------------------------------ reading files
def _cell(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def read_table(filename, data):
    """Rows of text cells from an .xlsx or .csv file (first sheet; delimiter ; , or tab guessed)."""
    name = (filename or "").lower()
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook  # Odoo ships it; only needed for Excel files
        try:
            book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except Exception as exc:  # corrupt or not really Excel
            raise ValueError("file_unreadable") from exc
        sheet = book.worksheets[0]
        rows = [[_cell(v) for v in row] for row in sheet.iter_rows(values_only=True)]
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
        sample = text[:4096]
        delimiter = max([";", ",", "\t"], key=sample.count)
        rows = [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter)]
    else:
        raise ValueError("file_type")
    rows = [row for row in rows if any(c for c in row)]
    if len(rows) > MAX_ROWS + 1:
        raise ValueError("too_many_rows")
    return rows


# ------------------------------------------------------------------ headers
def map_headers(header, kind):
    """{column index: field}, plus the headers not understood and the required fields missing."""
    aliases = {norm(alias): field for field, names in KINDS[kind].items() for alias in names}
    columns, unknown = {}, []
    for index, title in enumerate(header):
        field = aliases.get(norm(title))
        if field and field not in columns.values():
            columns[index] = field
        elif title.strip():
            unknown.append(title.strip())
    missing = [] if set(IDENTIFIERS[kind]) & set(columns.values()) else ["name"]
    return columns, unknown, missing


# ------------------------------------------------------------------ values
def number(text):
    """'1 234,50' / '1,234.50' / '12.5' / '' -> float or None; raises ValueError when not a number."""
    text = re.sub(r"[\s  ]|MAD|DH|DHS|د\.م\.?|درهم", "", str(text or ""), flags=re.I)
    if not text:
        return None
    if "," in text and "." in text:
        text = text.replace(",", "") if text.rfind(".") > text.rfind(",") else text.replace(".", "").replace(",", ".")
    elif "," in text:
        text = text.replace(",", ".")
    return float(text)


def ice(text):
    """Excel drops the leading zeros of an ICE typed as a number: put them back."""
    digits = re.sub(r"\s", "", text or "")
    if digits.isdigit() and 9 <= len(digits) < 15:
        digits = digits.zfill(15)
    return digits


def vat_rate(text):
    """'20', '20%', '0.2', 'exonéré' -> '20' / '10' / '0'; None when empty; ValueError otherwise."""
    if not (text or "").strip():
        return None
    if norm(text) in EXEMPT:
        return "0"
    value = number(str(text).replace("%", ""))
    if value is not None and 0 < value < 1:
        value *= 100
    rate = str(int(round(value))) if value is not None else None
    if rate not in ("20", "10", "0"):
        raise ValueError("vat")
    return rate


def _rows(rows, kind):
    if not rows:
        raise ValueError("empty")
    columns, unknown, missing = map_headers(rows[0], kind)
    out = []
    for offset, row in enumerate(rows[1:], start=2):
        raw = {field: (row[i] if i < len(row) else "").strip() for i, field in columns.items()}
        out.append((offset, raw))
    return columns, unknown, missing, out


def parse_contacts(rows):
    columns, unknown, missing, raw_rows = _rows(rows, "contacts")
    result, seen = [], {}
    for line, raw in raw_rows:
        errors, values = [], {}
        values["name"] = raw.get("name", "")[:200]
        role = norm(raw.get("role", ""))
        values["role"] = ROLES.get(role, "customer" if not role else None)
        if values["role"] is None:
            errors.append("role")
            values["role"] = ""
        values["ice"] = ice(raw.get("ice", ""))
        if values["ice"] and not ICE.match(values["ice"]):
            errors.append("ice")
        if not values["name"] and not ICE.match(values["ice"]):
            errors.insert(0, "name")
        values["email"] = raw.get("email", "").lower()
        if values["email"] and not EMAIL.match(values["email"]):
            errors.append("email")
        for field in ("if", "rc", "phone", "street", "city", "zip", "country"):
            values[field] = raw.get(field, "")[:200]
        company = norm(raw.get("company", ""))
        values["company"] = company not in NO if company else True
        keys = [k for k in (values["ice"], norm(values["name"])) if k]
        if any(k in seen for k in keys):
            errors.append("duplicate")
        for k in keys:
            seen.setdefault(k, line)
        result.append({"line": line, "values": values, "errors": errors})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": result}


def parse_products(rows):
    columns, unknown, missing, raw_rows = _rows(rows, "products")
    result, seen = [], {}
    for line, raw in raw_rows:
        errors, values = [], {}
        values["name"] = raw.get("name", "")[:200]
        values["code"] = raw.get("code", "")[:64]
        values["barcode"] = re.sub(r"\s", "", raw.get("barcode", ""))[:64]
        if not (values["name"] or values["code"] or values["barcode"]):
            errors.append("name")
        kind = norm(raw.get("kind", ""))
        values["kind"] = PRODUCT_KINDS.get(kind, "goods" if not kind else None)
        if values["kind"] is None:
            errors.append("kind")
            values["kind"] = ""
        for field in ("price", "cost", "qty"):
            try:
                values[field] = number(raw.get(field, ""))
                if values[field] is not None and values[field] < 0:
                    raise ValueError
            except ValueError:
                values[field] = None
                errors.append(field)
        if values["qty"] and values["kind"] == "service":
            errors.append("qty_service")
        try:
            values["vat"] = vat_rate(raw.get("vat", ""))
        except ValueError:
            values["vat"] = None
            errors.append("vat")
        # same matching order as the import: reference, then barcode, then (only without both) the name
        keys = [k for k in ("code:" + values["code"] if values["code"] else "",
                            "ean:" + values["barcode"] if values["barcode"] else "") if k]
        keys = keys or ([norm(values["name"])] if values["name"] else [])
        if any(k in seen for k in keys):
            errors.append("duplicate")
        for k in keys:
            seen.setdefault(k, line)
        result.append({"line": line, "values": values, "errors": errors})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": result}


PARSERS = {"contacts": parse_contacts, "products": parse_products}


def parse(kind, filename, data):
    if kind not in PARSERS:
        raise ValueError("kind")
    return PARSERS[kind](read_table(filename, data))
