// Which product this build is: the full ERP, or the schools-only edition (APP_EDITION=school),
// fixed when the image is built (pages are prerendered, so it cannot change at run time).
export type NavKey =
  | "dashboard" | "crm" | "sales" | "pos" | "invoices" | "collection" | "purchases" | "approvals" | "inventory"
  | "manufacturing" | "projects" | "school" | "import" | "accounting" | "payroll" | "subscription" | "settings";

const FULL: readonly NavKey[] = ["dashboard", "crm", "sales", "pos", "invoices", "collection", "purchases", "approvals",
  "inventory", "manufacturing", "projects", "school", "import", "accounting", "payroll", "subscription", "settings"];
const SCHOOL: readonly NavKey[] = ["school", "invoices", "collection", "payroll", "settings"];

export function isSchoolEdition(edition = process.env.APP_EDITION): boolean {
  return edition === "school";
}

/** The sidebar's entries for this edition. */
export function editionNav(edition = process.env.APP_EDITION): readonly NavKey[] {
  return isSchoolEdition(edition) ? SCHOOL : FULL;
}

/** The phone's bottom bar: the most used screens of this edition (the rest under "More"). */
export function editionQuick(edition = process.env.APP_EDITION): ReadonlyArray<readonly [NavKey, string]> {
  return isSchoolEdition(edition)
    ? [["school", "🏫"], ["invoices", "🧾"], ["collection", "📬"], ["settings", "⚙️"]]
    : [["dashboard", "🏠"], ["sales", "💼"], ["invoices", "🧾"], ["school", "🏫"]];
}
