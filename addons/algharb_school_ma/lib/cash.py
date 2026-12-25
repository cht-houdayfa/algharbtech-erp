"""Counting the cash of the register: how many of each note and coin. No Odoo import."""

# Dirham notes and coins in use, in dirhams.
DENOMINATIONS = ("200", "100", "50", "20", "10", "5", "2", "1", "0.5", "0.2", "0.1")


def clean_counts(counts):
    """{denomination: number} without the zeros; ValueError on anything else than whole positive numbers."""
    if not isinstance(counts, dict):
        raise ValueError("counts")
    out = {}
    for key, value in counts.items():
        if key not in DENOMINATIONS:
            raise ValueError(key)
        number = int(str(value or 0))
        if not 0 <= number <= 100000:
            raise ValueError(key)
        if number:
            out[key] = number
    return out


def count_total(counts):
    return sum(round(float(key) * 100) * int(number) for key, number in counts.items()) / 100
