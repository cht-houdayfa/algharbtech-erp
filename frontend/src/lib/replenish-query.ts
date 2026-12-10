// Pure helpers for replenishment (tested without Odoo).

export type ReplenishLine = { id: number; qty: number; supplier_id: number };

/** Rows chosen on the replenishment page, from the JSON `lines` field: each with a positive quantity and a supplier. */
export function readReplenishLines(raw: unknown): { lines: ReplenishLine[] } | { error: "empty" | "qty" | "supplier" } {
  let data: unknown;
  try {
    data = JSON.parse(String(raw || "[]"));
  } catch {
    return { error: "empty" };
  }
  if (!Array.isArray(data)) return { error: "empty" };
  const lines: ReplenishLine[] = [];
  for (const item of data.slice(0, 500)) {
    const l = (item ?? {}) as Record<string, unknown>;
    if (!l.selected) continue;
    const id = Number(l.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || qty <= 0) return { error: "qty" };
    const supplier = Number(l.supplierId);
    if (!Number.isInteger(supplier) || supplier <= 0) return { error: "supplier" };
    lines.push({ id, qty, supplier_id: supplier });
  }
  return lines.length ? { lines } : { error: "empty" };
}
