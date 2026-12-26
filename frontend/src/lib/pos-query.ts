// Pure helpers for the till (tested without Odoo).

export type CartLine = { productId: number; name: string; price: number; qty: number; discount: number; uom?: string; weighed?: boolean };
export type Payment = { methodId: number; type: "cash" | "bank" | "pay_later"; amount: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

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
  // Goods on credit are never turned into cash: no change when part of the sale goes on the account.
  const credit = payments.some((p) => p.type === "pay_later" && p.amount > 0);
  return { paid, due, change, ok: total > 0 && due === 0 && change <= cash && !(credit && change > 0) };
}

/** Adds a product to the cart, or one more of it. */
export function addToCart(lines: CartLine[], p: { id: number; name: string; price: number; uom?: string; weighed?: boolean }): CartLine[] {
  const i = lines.findIndex((l) => l.productId === p.id);
  if (i < 0) return [...lines, { productId: p.id, name: p.name, price: p.price, qty: 1, discount: 0, uom: p.uom, weighed: p.weighed }];
  return lines.map((l, j) => (j === i ? { ...l, qty: round3(l.qty + 1) } : l));
}

/** One step more or less on a cart line: a unit, or a quarter of a kilo for what is weighed. Nothing left = 0. */
export function stepQty(l: Pick<CartLine, "qty" | "weighed">, direction: 1 | -1): number {
  return Math.max(round3(l.qty + direction * (l.weighed ? 0.25 : 1)), 0);
}

/** The product a scanner or the Enter key means: the exact barcode, else the only one found. */
export function pickScanned<T extends { barcode: string }>(items: T[], query: string): T | undefined {
  return items.find((p) => p.barcode !== "" && p.barcode === query) ?? (items.length === 1 ? items[0] : undefined);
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
