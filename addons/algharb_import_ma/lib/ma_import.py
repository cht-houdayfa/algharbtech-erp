"""Reading a company's own lists (contacts, products) from Excel or CSV: pure helpers, tested on their own.

Columns are recognised by their header in Arabic, French or English, in any order. Each row gets
normalised values and a list of error codes the frontend shows in the user's language.
"""
import csv
import datetime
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
    text = re.sub(r"[\s_\-./()*:'’`°º#]+", " ", text)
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
# opening balances: the trial balance at the start date, and the unpaid invoices and bills behind it
BALANCE_FIELDS = {
    "code": ["account", "account code", "account number", "compte", "n compte", "n de compte", "numero de compte", "code compte",
             "رقم الحساب", "الحساب"],
    "label": ["label", "account name", "libelle", "intitule", "intitule du compte", "اسم الحساب", "البيان"],
    "debit": ["debit", "solde debiteur", "debit balance", "مدين", "الرصيد المدين"],
    "credit": ["credit", "solde crediteur", "credit balance", "دائن", "الرصيد الدائن"],
    "balance": ["balance", "solde", "الرصيد"],
}
OPEN_ITEM_FIELDS = {
    "partner": ["customer or supplier name", "partner", "name", "tiers", "nom", "nom du tiers", "raison sociale",
                "اسم العميل أو المورد", "الاسم", "الطرف"],
    "ice": CONTACT_FIELDS["ice"],
    "role": CONTACT_FIELDS["role"],
    "ref": ["invoice number", "invoice", "reference", "facture", "n facture", "n de facture", "numero de facture", "piece",
            "رقم الفاتورة", "المرجع"],
    "date": ["invoice date", "date", "date facture", "date de la facture", "تاريخ الفاتورة", "التاريخ"],
    "due": ["due date", "due", "echeance", "date d echeance", "تاريخ الاستحقاق"],
    "amount": ["amount due", "amount", "remaining", "reste a payer", "montant du", "montant", "المبلغ المتبقي", "المبلغ"],
}
EMPLOYEE_FIELDS = {
    "name": ["name", "employee", "full name", "nom", "nom et prenom", "nom complet", "salarie", "الاسم", "الاسم الكامل", "الأجير"],
    "cnss_name": ["name for cnss", "name in latin letters", "nom cnss", "nom pour la cnss", "nom en lettres latines",
                  "الاسم بالحروف اللاتينية", "الاسم لدى الضمان الاجتماعي"],
    "cin": ["cin", "national id", "id card", "carte nationale", "n cin", "رقم البطاقة الوطنية", "البطاقة الوطنية"],
    "cnss": ["cnss", "cnss number", "n cnss", "numero cnss", "immatriculation cnss", "matricule cnss", "رقم الضمان الاجتماعي",
             "رقم التسجيل في الضمان الاجتماعي"],
    "birthday": ["birth date", "date of birth", "birthday", "date de naissance", "تاريخ الازدياد", "تاريخ الميلاد"],
    "gender": ["gender", "sex", "sexe", "الجنس"],
    "job": ["job title", "job", "position", "poste", "fonction", "emploi", "المنصب", "الوظيفة"],
    "department": ["department", "departement", "service", "القسم", "المصلحة"],
    "email": ["work email", "email", "e mail", "e mail professionnel", "courriel", "البريد الإلكتروني"],
    "phone": ["mobile", "phone", "telephone", "gsm", "الهاتف"],
    "hire_date": ["hire date", "start date", "date d embauche", "date d entree", "تاريخ التشغيل", "تاريخ التوظيف"],
    "contract": ["contract", "contract type", "type de contrat", "contrat", "نوع العقد", "العقد"],
    "wage": ["monthly base salary", "base salary", "salary", "wage", "salaire de base", "salaire de base mensuel", "salaire",
             "الأجر الأساسي الشهري", "الأجر الأساسي", "الأجر"],
    "marital": ["marital status", "situation familiale", "etat civil", "الحالة العائلية"],
    "children": ["children", "dependent children", "number of children", "enfants", "nombre d enfants", "enfants a charge",
                 "عدد الأطفال", "الأطفال"],
    "seniority": ["seniority date", "date d anciennete", "anciennete depuis", "تاريخ الأقدمية"],
    "rib": ["rib", "bank account", "iban", "compte bancaire", "الحساب البنكي", "رقم الحساب البنكي"],
}
KINDS = {"contacts": CONTACT_FIELDS, "products": PRODUCT_FIELDS, "balances": BALANCE_FIELDS, "items": OPEN_ITEM_FIELDS,
         "employees": EMPLOYEE_FIELDS}
# a row needs one way to be identified: its name, or a key that can match an existing record
# (rows without a name can only update; the import reports them when nothing matches)
IDENTIFIERS = {"contacts": ["name", "ice"], "products": ["name", "code", "barcode"], "balances": ["code"],
               "items": ["partner", "ice"], "employees": ["name", "cin", "cnss"]}
# the column reported missing when none of the identifiers is there
MAIN_COLUMN = {"contacts": "name", "products": "name", "balances": "code", "items": "partner", "employees": "name"}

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
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.strftime("%Y-%m-%d")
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
    missing = [] if set(IDENTIFIERS[kind]) & set(columns.values()) else [MAIN_COLUMN[kind]]
    if kind == "balances" and not {"debit", "credit", "balance"} & set(columns.values()):
        missing.append("debit")
    if kind == "items" and "amount" not in columns.values():
        missing.append("amount")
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


def date_value(text):
    """'2026-12-31', '31/12/2026', '31-12-26', '2026-12-31 00:00:00' -> '2026-12-31'; None when empty."""
    text = (text or "").strip()
    if not text:
        return None
    text = text.split(" ")[0].split("T")[0]
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%d-%m-%y"):
        try:
            return datetime.datetime.strptime(text, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError("date")


def account_code(text):
    """Accounts are written '3421', '342100' or '3421 0000': digits only."""
    return re.sub(r"[\s.\-]", "", text or "")


def parse_balances(rows):
    columns, unknown, missing, raw_rows = _rows(rows, "balances")
    result, seen = [], set()
    for line, raw in raw_rows:
        errors, values = [], {"code": account_code(raw.get("code", ""))[:16], "label": raw.get("label", "")[:200]}
        if not values["code"].isdigit():
            errors.append("code")
        try:
            debit, credit = number(raw.get("debit", "")) or 0.0, number(raw.get("credit", "")) or 0.0
            balance = number(raw.get("balance", ""))
            if debit < 0 or credit < 0:
                raise ValueError
        except ValueError:
            debit = credit = 0.0
            balance = None
            errors.append("amount")
        if balance is not None and not (debit or credit):
            debit, credit = max(balance, 0.0), max(-balance, 0.0)
        # a debit and a credit on one row are netted: the opening entry carries the balance only
        net = round(debit - credit, 2)
        values["debit"], values["credit"] = max(net, 0.0), max(-net, 0.0)
        if values["code"] and values["code"] in seen:
            errors.append("duplicate")
        seen.add(values["code"])
        result.append({"line": line, "values": values, "errors": errors})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": result}


def parse_items(rows):
    columns, unknown, missing, raw_rows = _rows(rows, "items")
    result, seen = [], set()
    for line, raw in raw_rows:
        errors, values = [], {"partner": raw.get("partner", "")[:200], "ref": raw.get("ref", "")[:64]}
        values["ice"] = ice(raw.get("ice", ""))
        if values["ice"] and not ICE.match(values["ice"]):
            errors.append("ice")
        if not values["partner"] and not ICE.match(values["ice"]):
            errors.append("partner")
        role = norm(raw.get("role", ""))
        values["role"] = ROLES.get(role, "customer" if not role else None)
        if values["role"] not in ("customer", "supplier"):
            errors.append("role")  # an unpaid document is either a customer invoice or a supplier bill
            values["role"] = ""
        try:
            values["amount"] = number(raw.get("amount", ""))
            if not values["amount"]:
                raise ValueError
        except ValueError:
            values["amount"] = None
            errors.append("amount")
        for field in ("date", "due"):
            try:
                values[field] = date_value(raw.get(field, ""))
            except ValueError:
                values[field] = None
                errors.append(field)
        key = (values["role"], values["ice"] or norm(values["partner"]), values["ref"])
        if values["ref"] and key in seen:
            errors.append("duplicate")
        seen.add(key)
        result.append({"line": line, "values": values, "errors": errors})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": result}


CIN = re.compile(r"^[A-Z]{1,2}\d{1,7}$")
GENDER_WORDS = {"male": ["male", "man", "m", "homme", "h", "masculin", "ذكر", "رجل"],
                "female": ["female", "woman", "f", "femme", "feminin", "أنثى", "امرأة"]}
MARITAL_WORDS = {
    "single": ["single", "celibataire", "c", "أعزب", "عازب", "عزباء"],
    "married": ["married", "marie", "mariee", "m", "متزوج", "متزوجة"],
    "divorced": ["divorced", "divorce", "divorcee", "d", "مطلق", "مطلقة"],
    "widower": ["widowed", "widower", "widow", "veuf", "veuve", "v", "أرمل", "أرملة"],
}
CONTRACT_WORDS = {
    "permanent": ["permanent", "cdi", "indefinite", "عقد غير محدد المدة", "غير محدد المدة", "دائم"],
    "temporary": ["temporary", "fixed term", "cdd", "عقد محدد المدة", "محدد المدة", "مؤقت"],
    "intern": ["intern", "internship", "stage", "stagiaire", "anapec", "idmaj", "تدريب", "متدرب", "إدماج"],
    "interim": ["interim", "temp agency", "intérim", "مؤقت عبر وكالة", "عمل مؤقت"],
    "seasonal": ["seasonal", "saisonnier", "موسمي"],
    "part_time": ["part time", "temps partiel", "دوام جزئي"],
}
GENDERS, MARITALS, CONTRACTS = _lookup(GENDER_WORDS), _lookup(MARITAL_WORDS), _lookup(CONTRACT_WORDS)


def parse_employees(rows):
    columns, unknown, missing, raw_rows = _rows(rows, "employees")
    result, seen = [], set()
    for line, raw in raw_rows:
        errors, values = [], {"name": raw.get("name", "")[:200], "cnss_name": raw.get("cnss_name", "")[:200]}
        values["cin"] = re.sub(r"[\s\-]", "", raw.get("cin", "")).upper()[:16]
        if values["cin"] and not CIN.match(values["cin"]):
            errors.append("cin")
        cnss = re.sub(r"[\s\-.]", "", raw.get("cnss", ""))
        if cnss.isdigit() and 7 <= len(cnss) < 9:
            cnss = cnss.zfill(9)  # Excel drops leading zeros
        values["cnss"] = cnss
        if cnss and not re.match(r"^\d{9}$", cnss):
            errors.append("cnss")
        if not values["name"] and not values["cin"] and not values["cnss"]:
            errors.insert(0, "name")
        for field, words in (("gender", GENDERS), ("marital", MARITALS), ("contract", CONTRACTS)):
            text = norm(raw.get(field, ""))
            values[field] = words.get(text) if text else None
            if text and not values[field]:
                errors.append(field)
        for field in ("birthday", "hire_date", "seniority"):
            try:
                values[field] = date_value(raw.get(field, ""))
            except ValueError:
                values[field] = None
                errors.append(field)
        try:
            values["wage"] = number(raw.get("wage", ""))
            if values["wage"] is not None and values["wage"] < 0:
                raise ValueError
        except ValueError:
            values["wage"] = None
            errors.append("wage")
        try:
            children = number(raw.get("children", ""))
            if children is not None and (children < 0 or children != int(children) or children > 30):
                raise ValueError
            values["children"] = int(children) if children is not None else None
        except ValueError:
            values["children"] = None
            errors.append("children")
        values["email"] = raw.get("email", "").lower()
        if values["email"] and not EMAIL.match(values["email"]):
            errors.append("email")
        values["phone"] = raw.get("phone", "")[:32]
        for field in ("job", "department"):
            values[field] = raw.get(field, "")[:100]
        rib = re.sub(r"[\s\-.]", "", raw.get("rib", "")).upper()
        values["rib"] = rib
        if rib and not re.match(r"^(MA\d{2})?\d{24}$", rib):
            errors.append("rib")
        keys = [k for k in ("cin:" + values["cin"] if values["cin"] else "", "cnss:" + cnss if cnss else "") if k]
        keys = keys or ([norm(values["name"])] if values["name"] else [])
        if any(k in seen for k in keys):
            errors.append("duplicate")
        seen.update(keys)
        result.append({"line": line, "values": values, "errors": errors})
    return {"columns": sorted(set(columns.values())), "unknown": unknown, "missing": missing, "rows": result}


PARSERS = {"employees": parse_employees, "contacts": parse_contacts, "products": parse_products, "balances": parse_balances, "items": parse_items}


def parse(kind, filename, data):
    if kind not in PARSERS:
        raise ValueError("kind")
    return PARSERS[kind](read_table(filename, data))
