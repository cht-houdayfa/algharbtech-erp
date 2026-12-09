// Pure helpers for the corporate income tax screens: reading the options and adjustments form.

export const IS_CATEGORIES = ["standard", "financial"] as const;
export type IsCategory = (typeof IS_CATEGORIES)[number];
export type Adjustment = { kind: "add" | "deduct"; name: string; amount: number };
export type IsValues = {
  category: IsCategory; cm_reduced: boolean; cm_exempt: boolean; losses_carried: number; instalments_paid: number;
  adjustments: Adjustment[];
};

/** "12 500,50" or "12500.5" → 12500.5; null when not a positive number. */
export function parseAmount(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[\s  ]/g, "").replace(",", ".");
  if (s === "") return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  return Number(s);
}

/** Reads the form; adjustments come as a JSON list. Blank adjustment rows are dropped. */
export function parseIsForm(get: (name: string) => unknown): { values: IsValues | null; invalid: string[] } {
  const invalid: string[] = [];
  const category = String(get("category") ?? "standard");
  if (!(IS_CATEGORIES as readonly string[]).includes(category)) invalid.push("category");
  const losses = parseAmount(get("losses_carried"));
  if (losses === null) invalid.push("losses_carried");
  const instalments = parseAmount(get("instalments_paid"));
  if (instalments === null) invalid.push("instalments_paid");
  let rows: unknown;
  try {
    rows = JSON.parse(String(get("adjustments") ?? "[]"));
  } catch {
    rows = null;
  }
  const adjustments: Adjustment[] = [];
  if (!Array.isArray(rows)) invalid.push("adjustments");
  else {
    rows.forEach((row, i) => {
      const r = (row ?? {}) as Record<string, unknown>;
      const name = String(r.name ?? "").trim().slice(0, 200);
      const rawAmount = String(r.amount ?? "").trim();
      if (!name && !rawAmount) return;
      const amount = parseAmount(rawAmount);
      const kind = r.kind === "deduct" ? "deduct" : "add";
      if (!name || amount === null || amount === 0) invalid.push(`adjustment-${i}`);
      else adjustments.push({ kind, name, amount });
    });
  }
  if (invalid.length) return { values: null, invalid };
  return {
    values: {
      category: category as IsCategory, cm_reduced: get("cm_reduced") === "on", cm_exempt: get("cm_exempt") === "on",
      losses_carried: losses ?? 0, instalments_paid: instalments ?? 0, adjustments,
    },
    invalid,
  };
}
