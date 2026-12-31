"""The file giving device numbers to employees: reading its rows and deciding what changes."""
from .ma_attendance import badge_code

# Header words, lower case, of the template in the three languages and of usual hand-made files.
HEADERS = {
    "id": ("id", "employee id", "رقم الموظف", "المعرف", "identifiant", "n° employé"),
    "name": ("name", "employee", "الاسم", "الموظف", "nom", "employé", "salarié"),
    "code": ("number on the device", "badge", "الرقم في الجهاز", "رقم الجهاز", "n° sur l'appareil",
             "numéro sur l'appareil", "matricule"),
}


def _text(value):
    return " ".join(str(value or "").replace("’", "'").split()).casefold()


def columns(header):
    """{"id", "name", "code": column index} of the recognised headers."""
    found = {}
    for index, cell in enumerate(header):
        for key, words in HEADERS.items():
            if key not in found and _text(cell) in words:
                found[key] = index
    return found


def plan_codes(rows, employees, codes):
    """What the file would change.

    rows: the file's rows of text, header first.
    employees: {id: name} of the company.
    codes: {number: employee id} already given.
    Returns {"changes": [(employee id, new number)], "unchanged": n, "errors": [{"line", "error"}]}.
    An empty number leaves the employee as they are. Raises ValueError("empty" | "columns").
    """
    if len(rows) < 2:
        raise ValueError("empty")
    at = columns(rows[0])
    if "code" not in at or not ("id" in at or "name" in at):
        raise ValueError("columns")
    by_name = {}
    for employee_id, name in employees.items():
        by_name.setdefault(_text(name), []).append(employee_id)
    current = {}
    for code, employee_id in codes.items():
        current.setdefault(employee_id, []).append(code)

    def cell(row, key):
        index = at.get(key)
        return row[index].strip() if index is not None and index < len(row) else ""

    wanted, errors, unchanged, taken_in_file = {}, [], 0, set()
    for line, row in enumerate(rows[1:], start=2):
        code = badge_code(cell(row, "code"))
        if not code:
            continue
        given = cell(row, "id")
        if given:
            given = given[:-2] if given.endswith(".0") else given  # Excel writes whole numbers as 12.0
            matches = [int(given)] if given.isdigit() and int(given) in employees else []
        else:
            matches = by_name.get(_text(cell(row, "name")), [])
        if len(matches) != 1:
            errors.append({"line": line, "error": "ambiguous_name" if matches else "unknown_employee"})
        elif matches[0] in wanted:
            errors.append({"line": line, "error": "employee_twice"})
        elif code in taken_in_file:
            errors.append({"line": line, "error": "number_twice"})
        else:
            wanted[matches[0]] = (code, line)
            taken_in_file.add(code)

    changes = {}
    for employee_id, (code, line) in wanted.items():
        if code in current.get(employee_id, []):
            unchanged += 1
        else:
            changes[employee_id] = (code, line)
    # A number may move from one employee to another only if its owner gets a new one in the same file.
    while True:
        blocked = [e for e, (code, _line) in changes.items()
                   if codes.get(code) not in (None, e) and codes[code] not in changes]
        if not blocked:
            break
        for employee_id in blocked:
            errors.append({"line": changes.pop(employee_id)[1], "error": "number_taken"})
    errors.sort(key=lambda e: e["line"])
    return {"changes": [(e, code) for e, (code, _line) in changes.items()], "unchanged": unchanged, "errors": errors}
