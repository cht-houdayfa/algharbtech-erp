// Pure helpers for warehouses and transfers (tested without Odoo).

/** Lines of a new transfer from the JSON `lines` field: picked products with a positive quantity. */
export function readTransferLines(raw: unknown): { lines: { product_id: number; qty: number }[] } | { error: "empty" | "qty" | "product" } {
  let data: unknown;
  try {
    data = JSON.parse(String(raw || "[]"));
  } catch {
    return { error: "empty" };
  }
  if (!Array.isArray(data)) return { error: "empty" };
  const lines: { product_id: number; qty: number }[] = [];
  for (const item of data.slice(0, 200)) {
    const l = (item ?? {}) as Record<string, unknown>;
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    const id = Number(l.productId);
    if (!String(l.description ?? "").trim() && !qty) continue;
    if (!Number.isInteger(id) || id <= 0) return { error: "product" };
    if (!Number.isFinite(qty) || qty < 0) return { error: "qty" };
    if (qty > 0) lines.push({ product_id: id, qty });
  }
  return lines.length ? { lines } : { error: "empty" };
}

/** Warehouse short code as Odoo wants it: 1 to 5 letters or digits, upper case; null if invalid. */
export function parseWarehouseCode(value: unknown): string | null {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{1,5}$/.test(code) ? code : null;
}

/** A warehouse id from a query or form value, or null for "all warehouses". */
export function parseWarehouseId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
