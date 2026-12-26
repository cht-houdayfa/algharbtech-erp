import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

/** Switches between purchase orders, vendor bills and replenishment. */
export function PurchaseTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: "orders" | "bills" | "replenishment" }) {
  const tabs = [["orders", `/${locale}/purchases/orders`], ["bills", `/${locale}/purchases`], ["replenishment", `/${locale}/purchases/replenishment`]] as const;
  return (
    <nav aria-label={dict.po.title} className="mb-6 flex gap-4 border-b border-sand-200 text-sm sm:gap-6">
      {tabs.map(([key, href]) => (
        <Link key={key} href={href} aria-current={key === active ? "page" : undefined}
          className={`-mb-px border-b-2 pb-3 ${key === active ? "border-brand-600 font-semibold text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>
          {dict.po.tabs[key]}
        </Link>
      ))}
    </nav>
  );
}
