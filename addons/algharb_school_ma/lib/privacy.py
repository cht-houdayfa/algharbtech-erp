"""How long personal data is kept (law 09-08: no longer than needed), and small helpers. No Odoo here."""

KEEP_AFTER_LEAVING = 365  # days: health record, identity card numbers
KEEP_UNDECIDED = 30  # days: health details of an application refused or withdrawn (it can still be reopened)


def _lines(text):
    return [line.rstrip() for line in str(text or "").strip().splitlines()]


def without(note, copied):
    """The note without the lines copied into it from another text; what the office wrote itself stays."""
    lines, taken = _lines(note), _lines(copied)
    if taken:
        for i in range(len(lines) - len(taken) + 1):
            if lines[i:i + len(taken)] == taken:
                lines = lines[:i] + lines[i + len(taken):]
                break
    return "\n".join(lines).strip()
