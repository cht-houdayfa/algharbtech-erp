// Receipts and deliveries (pure helpers, tested without Odoo).

export const OPERATION_KINDS = ["incoming", "outgoing", "internal"] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];
export const OPERATION_STATUSES = ["todo", "done", "all"] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

export function parseStatus(value: unknown): OperationStatus {
  return (OPERATION_STATUSES as readonly string[]).includes(String(value)) ? (value as OperationStatus) : "todo";
}

/** Route of the list of a kind of operation. */
export const operationsPath = (kind: OperationKind) =>
  kind === "incoming" ? "/inventory/receipts" : kind === "outgoing" ? "/inventory/deliveries" : "/inventory/transfers";

/** A quantity typed with a comma or a point; empty is 0. Null if invalid. */
export function parseQty(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/[\s  ]/g, "").replace(",", ".");
  if (!text) return 0;
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(text)) return null;
  return Number(text);
}

/**
 * Quantities typed on the lines of an operation (fields `qty_<move id>`), for the moves listed in
 * `moves`. Returns the quantities by move id, or the move id of the first invalid line, or "empty".
 */
export function readQuantities(form: FormData, moves: number[]): { quantities: Record<string, number> } | { error: "qty"; move: number } | { error: "empty" } {
  const quantities: Record<string, number> = {};
  for (const id of moves) {
    const qty = parseQty(form.get(`qty_${id}`));
    if (qty === null) return { error: "qty", move: id };
    if (qty > 0) quantities[String(id)] = qty;
  }
  if (!Object.keys(quantities).length) return { error: "empty" };
  return { quantities };
}

/** What stays to receive or deliver after this validation, line by line (never below zero). */
export function remaining(lines: { move_id: number; ordered: number }[], quantities: Record<string, number>) {
  return lines.reduce((sum, l) => sum + Math.max(0, l.ordered - (quantities[String(l.move_id)] ?? 0)), 0);
}

/** Route of the credit note made from a return: customer credit notes are invoices, supplier ones bills. */
export const creditNotePath = (note: { id: number; move_type: string }) =>
  `${note.move_type === "in_refund" ? "/purchases" : "/invoices"}/${note.id}`;

/** Quantities to return, each at most what can still be returned on its line (Odoo checks again). */
export function readReturn(form: FormData, lines: { move_id: number; returnable: number }[]):
  { quantities: Record<string, number> } | { error: "qty" | "tooMuch"; move: number } | { error: "empty" } {
  const read = readQuantities(form, lines.map((l) => l.move_id));
  if ("error" in read) return read;
  for (const l of lines) {
    if ((read.quantities[String(l.move_id)] ?? 0) > l.returnable + 1e-6) return { error: "tooMuch", move: l.move_id };
  }
  return read;
}

// ---------------------------------------------------------------------- lots and serial numbers
export type LotEntry = { name: string; qty: number; expiry: string } | { lot_id: number; qty: number };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lots typed on the tracked lines of a receipt or delivery: JSON {move id: entries} from the
 * `lots` field. Keeps only the moves listed, drops empty entries; returns the lots or the move of
 * the first invalid entry.
 */
export function readLots(raw: unknown, moves: number[]): { lots: Record<string, LotEntry[]> } | { error: "lot" | "qty" | "expiry"; move: number } {
  let data: unknown;
  try {
    data = JSON.parse(String(raw || "{}"));
  } catch {
    return { lots: {} };
  }
  const lots: Record<string, LotEntry[]> = {};
  if (!data || typeof data !== "object") return { lots };
  for (const move of moves) {
    const entries = (data as Record<string, unknown>)[String(move)];
    if (!Array.isArray(entries)) continue;
    const out: LotEntry[] = [];
    for (const e of entries.slice(0, 500)) {
      if (!e || typeof e !== "object") continue;
      const entry = e as Record<string, unknown>;
      const qty = parseQty(entry.qty);
      if (qty === null) return { error: "qty", move };
      if (!qty) continue;
      if (entry.lot_id !== undefined) {
        const id = Number(entry.lot_id);
        if (!Number.isInteger(id) || id <= 0) return { error: "lot", move };
        out.push({ lot_id: id, qty });
        continue;
      }
      const name = String(entry.name ?? "").trim().slice(0, 64);
      if (!name) return { error: "lot", move };
      const expiry = String(entry.expiry ?? "").trim();
      if (expiry && !DAY.test(expiry)) return { error: "expiry", move };
      out.push({ name, qty, expiry });
    }
    lots[String(move)] = out;
  }
  return { lots };
}

/** Serial numbers typed one per line (or separated by commas): each counts for one unit, no repeats. */
export function serialEntries(text: string, expiry: string) {
  const names = [...new Set(text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
  return names.map((name) => ({ name, qty: 1, expiry }));
}

/** First-to-expire-first lots to cover a quantity, never from an expired lot. */
export function fefo(lots: { lot_id: number; qty: number; expired?: boolean }[], wanted: number): Record<number, number> {
  const out: Record<number, number> = {};
  let left = wanted;
  for (const l of lots) {
    if (left <= 0) break;
    if (l.expired || l.qty <= 0) continue;
    const take = Math.min(l.qty, left);
    out[l.lot_id] = Math.round(take * 1000) / 1000;
    left -= take;
  }
  return out;
}

/** Lots to return, from fields `lot_<move>_<lot>`; `lotlines` lists "move:lot:max" entries. */
export function readReturnLots(form: FormData): { lots: Record<string, Record<string, number>> } | { error: "qty" | "tooMuch"; move: number } {
  const lots: Record<string, Record<string, number>> = {};
  for (const part of String(form.get("lotlines") ?? "").split(",").filter(Boolean)) {
    const [move, lot, max] = part.split(":").map(Number);
    if (![move, lot].every((n) => Number.isInteger(n) && n > 0) || !Number.isFinite(max)) continue;
    const qty = parseQty(form.get(`lot_${move}_${lot}`));
    if (qty === null) return { error: "qty", move };
    if (qty > max + 1e-6) return { error: "tooMuch", move };
    lots[String(move)] ??= {};
    if (qty) lots[String(move)][String(lot)] = qty;
  }
  return { lots };
}
