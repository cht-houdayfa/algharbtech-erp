"""An Excel or CSV file as rows of text."""
import csv
import datetime
import io

MAX_ROWS = 20000


def _cell(value):
    if isinstance(value, datetime.datetime):
        return value.replace(microsecond=0).isoformat(sep=" ")
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, datetime.time):
        return value.replace(microsecond=0).isoformat()
    return "" if value is None else str(value).strip()


def read_rows(data, filename):
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook  # Odoo ships it; only needed for Excel files
        try:
            book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
            rows = [[_cell(v) for v in row] for row in book.worksheets[0].iter_rows(values_only=True, max_row=MAX_ROWS + 2)]
            book.close()
        except Exception as exc:  # corrupt or not really Excel
            raise ValueError("file_unreadable") from exc
    elif name.endswith((".csv", ".txt", ".dat")):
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
