import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

const TABS = [
  ["day", "/attendance"], ["month", "/attendance/month"], ["requests", "/attendance/requests"],
  ["import", "/attendance/import"], ["employees", "/attendance/employees"], ["settings", "/attendance/settings"],
] as const;

export function AttendanceTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={dict.nav.attendance} className="mb-5 flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
      {TABS.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`rounded-lg px-4 py-1.5 font-semibold ${active === key ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {dict.attendance.tabs[key]}
        </Link>
      ))}
    </nav>
  );
}
