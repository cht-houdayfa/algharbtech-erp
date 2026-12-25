import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

const TABS = [["overview", "/school"], ["dashboard", "/school/dashboard"], ["admissions", "/school/admissions"], ["students", "/school/students"], ["attendance", "/school/attendance"], ["life", "/school/life"], ["health", "/school/health"], ["grades", "/school/grades"], ["exams", "/school/exams"], ["massar", "/school/massar"], ["observations", "/school/observations"], ["competencies", "/school/competencies"], ["diary", "/school/diary"], ["messages", "/school/messages"], ["transport", "/school/transport"], ["canteen", "/school/canteen"], ["timetable", "/school/timetable"], ["calendar", "/school/calendar"], ["contracts", "/school/contracts"], ["teachers", "/school/teachers"], ["absences", "/school/absences"], ["yearEnd", "/school/year-end"], ["classes", "/school/classes"], ["billing", "/school/billing"], ["cheques", "/school/cheques"], ["cash", "/school/cash"], ["families", "/school/families"], ["import", "/school/import"]] as const;

/** Sub-navigation of the School area. */
export function SchoolTabs({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={dict.nav.school} className="mb-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sand-100 p-1 text-sm">
      {TABS.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`whitespace-nowrap rounded-lg px-4 py-1.5 font-semibold ${active === key ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
          {dict.school.tabs[key]}
        </Link>
      ))}
    </nav>
  );
}
