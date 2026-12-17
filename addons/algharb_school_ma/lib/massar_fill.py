"""Filling a class's marks file exported from Massar, so the school uploads it back instead of typing every mark.

Massar publishes no layout for this file and only takes back the file it exported, so nothing is generated here:
the file is read as it is, the column of Massar codes is found by its content (a capital letter and nine digits),
the mark columns are offered by their header, and only the chosen column's cells of the found pupils are written.
Pure helpers, tested on their own (openpyxl is an Odoo requirement).
"""
import datetime
import io
import re

MASSAR_CELL = re.compile(r"^\s*([A-Za-z]\d{9})\s*$")
MAX_BYTES = 5 * 1024 * 1024
MAX_CELLS = 200_000          # a class file is a few thousand cells; anything far larger is not one
MIN_CODES = 1


class MassarFileError(ValueError):
    """code: not_xlsx | no_codes | sheet | column | too_big"""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _load(data):
    from openpyxl import load_workbook
    if not data or len(data) > MAX_BYTES:
        raise MassarFileError("too_big" if data else "not_xlsx")
    try:
        return load_workbook(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001 - anything openpyxl cannot read is "not an Excel file"
        raise MassarFileError("not_xlsx") from e


def _text(value):
    return re.sub(r"\s+", " ", str(value)).strip() if value is not None else ""


def _numbering(ws, column, rows):
    """True for a column counting the pupils: whole numbers going up by one a row."""
    filled = [(r, ws.cell(r, column).value) for r in rows if ws.cell(r, column).value not in (None, "")]
    if len(filled) < 2 or not all(isinstance(v, int) and not isinstance(v, bool) for _r, v in filled):
        return False
    return all(b[1] - a[1] == b[0] - a[0] for a, b in zip(filled, filled[1:]))


def _scan_sheet(ws):
    """(code column, {row: code}, header row, [(column, header)]) of one sheet, or None without Massar codes."""
    if (ws.max_row or 0) * (ws.max_column or 0) > MAX_CELLS:
        raise MassarFileError("too_big")
    by_col = {}
    for row in ws.iter_rows():
        for cell in row:
            if isinstance(cell.value, str):
                m = MASSAR_CELL.match(cell.value)
                if m:
                    by_col.setdefault(cell.column, {})[cell.row] = m.group(1).upper()
    if not by_col:
        return None
    code_col, rows = max(by_col.items(), key=lambda item: len(item[1]))
    if len(rows) < MIN_CODES:
        return None
    first = min(rows)
    # The header: the closest row above the first pupil with at least two texts.
    header_row = None
    for r in range(first - 1, 0, -1):
        texts = [c for c in range(1, (ws.max_column or 0) + 1) if _text(ws.cell(r, c).value)]
        if len(texts) >= 2:
            header_row = r
            break
    columns = []
    for c in range(1, (ws.max_column or 0) + 1):
        if c == code_col:
            continue
        # The header may span several rows (e.g. "الفرض 1" over "النقطة"): join the texts of up to 3 rows above.
        parts = []
        for r in range(max(1, (header_row or first) - 2), first):
            text = _text(ws.cell(r, c).value)
            if text and text not in parts:
                parts.append(text)
        header = " / ".join(parts)
        values = [ws.cell(r, c).value for r in rows]
        texts = [v for v in values if (isinstance(v, str) and _text(v)) or isinstance(v, (datetime.date, datetime.time))]
        if not header or len(texts) > len(rows) / 2:
            continue  # names, dates of birth and the like: pupils' own text, not marks
        if _numbering(ws, c, sorted(rows)):
            continue  # the row numbers (رت)
        columns.append({"index": c, "header": header, "filled": sum(1 for v in values if v not in (None, ""))})
    return code_col, rows, header_row, columns


def scan(data):
    """The sheets that list pupils by Massar code, each with its candidate mark columns."""
    wb = _load(data)
    sheets = []
    for ws in wb.worksheets:
        found = _scan_sheet(ws)
        if found:
            code_col, rows, header_row, columns = found
            sheets.append({"name": ws.title, "pupils": len(rows), "columns": columns})
    if not sheets:
        raise MassarFileError("no_codes")
    return sheets


def fill(data, sheet, column, marks, scale=20.0):
    """Writes marks into a column of the sheet. marks: {massar code: mark out of 20 or None}; written out of
    `scale` (Massar marks primary school out of 10), rounded to two decimals. Returns (bytes, report)."""
    wb = _load(data)
    if sheet not in wb.sheetnames:
        raise MassarFileError("sheet")
    ws = wb[sheet]
    found = _scan_sheet(ws)
    if not found:
        raise MassarFileError("no_codes")
    code_col, rows, _header_row, columns = found
    if column not in {c["index"] for c in columns}:
        raise MassarFileError("column")
    wanted = {code.upper(): mark for code, mark in marks.items() if code}
    written, no_mark, unknown = 0, [], []
    for row, code in sorted(rows.items()):
        if code not in wanted:
            unknown.append(code)  # in Massar's class but not in ours (or no Massar code recorded for the pupil)
            continue
        mark = wanted[code]
        if mark is None:
            no_mark.append(code)
            continue
        cell = ws.cell(row, column)
        cell.value = round(float(mark) * scale / 20.0, 2)
        written += 1
    missing = sorted(set(wanted) - set(rows.values()))  # ours, not in Massar's file
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue(), {"written": written, "no_mark": no_mark, "unknown": unknown, "missing": missing}
