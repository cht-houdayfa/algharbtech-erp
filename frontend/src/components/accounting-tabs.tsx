import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

const TABS = [["bank", "/bank"], ["vat", "/vat"], ["statements", "/statements"], ["corporateTax", "/corporate-tax"]] as const;

/** Sub-navigation of the Accounting area. */
export function AccountingTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={dict.nav.accounting} className="mb-5 flex gap-1 rounded-xl bg-sand-100 p-1 text-sm w-fit">
      {TABS.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`rounded-lg px-4 py-1.5 font-semibold ${active === key ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {dict.accountingTabs[key]}
        </Link>
      ))}
    </nav>
  );
}
