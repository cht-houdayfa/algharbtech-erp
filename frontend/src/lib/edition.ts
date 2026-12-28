// Which product this build is: the full ERP, the schools-only edition (APP_EDITION=school) or the grocery
// edition (APP_EDITION=grocery), fixed when the image is built (pages are prerendered, so it cannot change
// at run time).
export type NavKey =
  | "dashboard" | "crm" | "sales" | "pos" | "debts" | "invoices" | "collection" | "purchases" | "approvals" | "inventory"
  | "manufacturing" | "projects" | "school" | "import" | "accounting" | "attendance" | "selfService" | "payroll" | "subscription" | "settings";

const FULL: readonly NavKey[] = ["dashboard", "crm", "sales", "pos", "debts", "invoices", "collection", "purchases", "approvals",
  "inventory", "manufacturing", "projects", "school", "import", "accounting", "attendance", "selfService", "payroll", "subscription", "settings"];
const SCHOOL: readonly NavKey[] = ["school", "invoices", "collection", "attendance", "selfService", "payroll", "settings"];
const GROCERY: readonly NavKey[] = ["dashboard", "pos", "debts", "inventory", "purchases", "invoices", "import", "settings"];

export function isSchoolEdition(edition = process.env.APP_EDITION): boolean {
  return edition === "school";
}

export function isGroceryEdition(edition = process.env.APP_EDITION): boolean {
  return edition === "grocery";
}

/** The sidebar's entries for this edition. */
export function editionNav(edition = process.env.APP_EDITION): readonly NavKey[] {
  return isSchoolEdition(edition) ? SCHOOL : isGroceryEdition(edition) ? GROCERY : FULL;
}

/** The phone's bottom bar: the most used screens of this edition (the rest under "More"). */
export function editionQuick(edition = process.env.APP_EDITION): ReadonlyArray<readonly [NavKey, string]> {
  if (isSchoolEdition(edition)) return [["school", "🏫"], ["invoices", "🧾"], ["collection", "📬"], ["settings", "⚙️"]];
  if (isGroceryEdition(edition)) return [["dashboard", "🏠"], ["pos", "🛒"], ["debts", "📒"], ["inventory", "📦"]];
  return [["dashboard", "🏠"], ["sales", "💼"], ["invoices", "🧾"], ["school", "🏫"]];
}
