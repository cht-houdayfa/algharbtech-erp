// Pure helpers for the till (tested without Odoo).

export type CartLine = { productId: number; name: string; price: number; qty: number; discount: number };
export type Payment = { methodId: number; type: "cash" | "bank"; amount: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A cart line's total, VAT included, after its discount. */
export function lineTotal(l: CartLine): number {
  return round2(l.price * l.qty * (1 - l.discount / 100));
}

export function cartTotal(lines: CartLine[]): number {
  return round2(lines.reduce((s, l) => s + lineTotal(l), 0));
}

/** What is still due, and the change to give back: only cash can give change. */
export function settle(total: number, payments: Payment[]): { paid: number; due: number; change: number; ok: boolean } {
  const paid = round2(payments.reduce((s, p) => s + (p.amount > 0 ? p.amount : 0), 0));
  const cash = round2(payments.filter((p) => p.type === "cash").reduce((s, p) => s + (p.amount > 0 ? p.amount : 0), 0));
  const due = round2(Math.max(total - paid, 0));
  const change = round2(Math.max(paid - total, 0));
  return { paid, due, change, ok: total > 0 && due === 0 && change <= cash };
}

/** Adds a product to the cart, or one more of it. */
export function addToCart(lines: CartLine[], p: { id: number; name: string; price: number }): CartLine[] {
  const i = lines.findIndex((l) => l.productId === p.id);
  if (i < 0) return [...lines, { productId: p.id, name: p.name, price: p.price, qty: 1, discount: 0 }];
  return lines.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
}

/** The sale as the server action sends it to Odoo, read back from the form's JSON fields. */
export function readSale(rawLines: unknown, rawPayments: unknown):
  { lines: { product_id: number; qty: number; discount: number }[]; payments: { method_id: number; amount: number }[] } | { error: "empty" | "qty" | "payment" } {
  let lines: unknown, payments: unknown;
  try {
    lines = JSON.parse(String(rawLines || "[]"));
    payments = JSON.parse(String(rawPayments || "[]"));
  } catch {
    return { error: "empty" };
  }
  if (!Array.isArray(lines) || !lines.length) return { error: "empty" };
  if (!Array.isArray(payments)) return { error: "payment" };
  const outLines = [];
  for (const item of lines.slice(0, 200)) {
    const l = (item ?? {}) as Record<string, unknown>;
    const id = Number(l.productId), qty = Number(l.qty), discount = Number(l.discount ?? 0);
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(qty) || qty <= 0 || !(discount >= 0 && discount <= 100)) return { error: "qty" };
    outLines.push({ product_id: id, qty, discount });
  }
  const outPayments = [];
  for (const item of payments.slice(0, 10)) {
    const p = (item ?? {}) as Record<string, unknown>;
    const id = Number(p.methodId), amount = Number(p.amount);
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(amount)) return { error: "payment" };
    if (amount > 0) outPayments.push({ method_id: id, amount: round2(amount) });
  }
  if (!outPayments.length) return { error: "payment" };
  return { lines: outLines, payments: outPayments };
}

/** An amount typed by the cashier ("1 250,50" or "1250.5"); NaN when it is not one. */
export function parseAmount(value: unknown): number {
  const s = String(value ?? "").replace(/\s/g, "").replace(",", ".");
  return s === "" ? NaN : Number(s);
}
