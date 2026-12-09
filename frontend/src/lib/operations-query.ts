// Receipts and deliveries (pure helpers, tested without Odoo).

export const OPERATION_KINDS = ["incoming", "outgoing"] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];
export const OPERATION_STATUSES = ["todo", "done", "all"] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

export function parseStatus(value: unknown): OperationStatus {
  return (OPERATION_STATUSES as readonly string[]).includes(String(value)) ? (value as OperationStatus) : "todo";
}

/** Route of the list of a kind of operation. */
export const operationsPath = (kind: OperationKind) => (kind === "incoming" ? "/inventory/receipts" : "/inventory/deliveries");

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
