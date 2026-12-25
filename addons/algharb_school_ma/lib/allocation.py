"""Which pupil and which service a family's payment settles: pure helpers (no Odoo).

An invoice keeps one balance in accounting; these helpers spread what was paid on it over its lines (one line
per pupil and fee). A payment the office split by hand settles the lines it named first; anything else is
spread in a fixed order: registration, insurance, then tuition, then the other services, oldest line first.
"""

KIND_ORDER = {"registration": 0, "insurance": 1, "tuition": 2, "transport": 3, "canteen": 4}


def cents(value):
    return int(round(float(value or 0) * 100))


def fit(totals, target):
    """Line totals (in cents) adjusted so they add up to the invoice total: rounding goes to the last line."""
    totals = list(totals)
    if totals:
        totals[-1] += target - sum(totals)
    return totals


def allocate(lines, partials):
    """lines: [{"key", "total", "order"}] (total in cents, order: the auto order); partials: [{"id", "amount",
    "explicit": {key: cents}}] in the order they were paid (amount in cents). Returns ({partial id: {key: cents}},
    {key: cents left to pay})."""
    left = {line["key"]: max(0, line["total"]) for line in lines}
    auto = [line["key"] for line in sorted(lines, key=lambda l: l["order"])]
    result = {}
    for partial in partials:
        rest, out = max(0, partial["amount"]), {}
        for key, amount in (partial.get("explicit") or {}).items():
            take = min(max(0, amount), left.get(key, 0), rest)
            if take:
                out[key] = out.get(key, 0) + take
                left[key] -= take
                rest -= take
        for key in auto:
            if not rest:
                break
            take = min(left[key], rest)
            if take:
                out[key] = out.get(key, 0) + take
                left[key] -= take
                rest -= take
        if rest and auto:  # paid more than the lines (rounding): kept on the last line
            out[auto[-1]] = out.get(auto[-1], 0) + rest
        result[partial["id"]] = out
    return result, left


def spread(open_lines, wanted):
    """What to pay on each open line for the amounts asked per group (a pupil and a fee).
    open_lines: [{"id", "group", "residual"}] oldest first (residual in cents); wanted: {group: cents}.
    Returns {line id: cents}; raises ValueError(group) when a group is asked more than it owes."""
    out = {}
    for group, amount in wanted.items():
        rest = amount
        for line in open_lines:
            if rest <= 0:
                break
            if line["group"] != group or line["residual"] <= 0:
                continue
            take = min(line["residual"], rest)
            out[line["id"]] = out.get(line["id"], 0) + take
            rest -= take
        if rest > 0:
            raise ValueError(group)
    return out
