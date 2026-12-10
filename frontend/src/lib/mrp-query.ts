// Manufacturing (pure helpers, tested without Odoo).

export const MRP_STATUSES = ["todo", "done", "cancel", "all"] as const;
export type MrpStatus = (typeof MRP_STATUSES)[number];

export function parseMrpStatus(value: unknown): MrpStatus {
  return (MRP_STATUSES as readonly string[]).includes(String(value)) ? (value as MrpStatus) : "todo";
}

/** A positive or zero amount typed with a comma or a point; null if invalid. Empty is 0. */
export function parseNumber(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/[\s  ]/g, "").replace(",", ".");
  if (!text) return 0;
  if (!/^\d{1,9}(\.\d{1,4})?$/.test(text)) return null;
  return Number(text);
}

/** Margin of a product made: sale price (VAT excluded) less its unit cost, and that as a share of the price. */
export function margin(price: number, cost: number): { amount: number; rate: number | null } {
  const amount = Math.round((price - cost) * 100) / 100;
  return { amount, rate: price > 0 ? amount / price : null };
}

/** Tone of a manufacturing order's badge. */
export function productionTone(status: string): "success" | "warning" | "danger" | "brand" | "neutral" {
  if (status === "done") return "success";
  if (status === "ready") return "brand";
  if (status === "waiting") return "warning";
  if (status === "cancel") return "danger";
  return "neutral";
}
