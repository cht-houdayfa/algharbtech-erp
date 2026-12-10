// Projects (pure helpers, tested without Odoo).

/** Hours typed as 1.5, 1,5 or 1:30 (hours and minutes); null if invalid. Empty is 0. */
export function parseHours(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!text) return 0;
  const hm = /^(\d{1,3}):([0-5]\d)$/.exec(text);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text);
}

/** Hours shown as 7 h 30. */
export function formatHours(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** Share of the budget of hours used (null without a budget), and whether it is exceeded. */
export function budgetUse(spent: number, allocated: number): { share: number | null; over: boolean } {
  if (!allocated) return { share: null, over: false };
  return { share: spent / allocated, over: spent > allocated };
}

/** Whether a task's deadline (YYYY-MM-DD) has passed on the given day. */
export function isLate(deadline: string | false, done: boolean, today: string): boolean {
  return Boolean(deadline) && !done && (deadline as string) < today;
}
