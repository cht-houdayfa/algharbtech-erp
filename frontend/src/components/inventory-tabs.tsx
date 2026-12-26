import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { isGroceryEdition } from "@/lib/edition";

const TABS = [
  ["products", "/inventory"], ["lots", "/inventory/lots"], ["receipts", "/inventory/receipts"], ["deliveries", "/inventory/deliveries"],
  ["transfers", "/inventory/transfers"], ["warehouses", "/inventory/warehouses"],
] as const;

// One small shop: no deliveries to customers, no other warehouse.
const SHOWN = isGroceryEdition() ? TABS.filter(([key]) => ["products", "lots", "receipts"].includes(key)) : TABS;

/** Sub-navigation of the Inventory area: products, lots, receipts, deliveries, transfers, warehouses. */
export function InventoryTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={dict.nav.inventory} className="mb-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sand-100 p-1 text-sm">
      {SHOWN.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`whitespace-nowrap rounded-lg px-4 py-1.5 font-semibold ${active === key ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {dict.inventoryTabs[key]}
        </Link>
      ))}
    </nav>
  );
}
