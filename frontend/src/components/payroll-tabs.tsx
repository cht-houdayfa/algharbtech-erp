import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

const TABS = [
  ["payslips", "/payroll"], ["employees", "/payroll/employees"], ["advances", "/payroll/advances"],
  ["elements", "/payroll/elements"], ["cnss", "/payroll/cnss"], ["ir", "/payroll/ir"],
] as const;

/** Sub-navigation of the Payroll area: monthly payslips and the two payroll declarations. */
export function PayrollTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={dict.nav.payroll} className="mb-5 flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
      {TABS.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`rounded-lg px-4 py-1.5 font-semibold ${active === key ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {dict.payrollTabs[key]}
        </Link>
      ))}
    </nav>
  );
}
