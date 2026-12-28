import Link from "next/link";
import { InstallButton } from "./pwa";
import { CompOutbox } from "./comp-outbox";
import { ObsOutbox } from "./obs-outbox";
import { RollOutbox } from "./roll-outbox";
import { Suspense, type ReactNode } from "react";
import { logout } from "@/app/auth-actions";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";
import { CompanyName } from "./user-menu";

const tabs = [["today", ""], ["timetable", "/timetable"], ["diary", "/diary"], ["exams", "/exams"], ["massar", "/massar"], ["report", "/report"], ["announcements", "/announcements"]] as const;

/** The teachers' area: the school's name, two tabs, the language and sign-out. Works on a phone first. */
export function TeacherShell({ locale, dict, active, path, children }: {
  locale: Locale; dict: Dictionary; active: "today" | "timetable" | "diary" | "exams" | "massar" | "report" | "announcements" | "class"; path: string; children: ReactNode;
}) {
  const t = dict.teacher;
  return (
    <div className="min-h-screen bg-sand-50">
      <header className="border-b border-sand-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="grid size-9 place-items-center rounded-xl bg-accent-500 font-bold text-white">غ</div>
          <div className="min-w-0">
            <p className="truncate font-bold"><Suspense fallback={null}><CompanyName fallback={dict.app.company} /></Suspense></p>
            <p className="text-xs text-ink-500">{t.area}</p>
          </div>
          <nav aria-label={dict.app.language} className="ms-auto flex gap-1 rounded-xl bg-sand-100 p-1 text-xs">
            {locales.map((l) => (
              <Link key={l} href={`/${l}/teacher${path}`} hrefLang={l} lang={l}
                className={`rounded-lg px-2.5 py-1 ${l === locale ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                {localeMeta[l].label}
              </Link>
            ))}
          </nav>
          <Link href={`/${locale}/me`} className="rounded-lg px-3 py-1.5 text-sm text-brand-700 hover:bg-brand-50">{dict.app.myRequests}</Link>
          <InstallButton t={dict.pwa} className="text-brand-700 hover:bg-brand-50" />
          <Suspense><SignOut locale={locale} label={dict.app.logout} /></Suspense>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 text-sm">
          {tabs.map(([key, href]) => (
            <Link key={key} href={`/${locale}/teacher${href}`} aria-current={active === key ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-2.5 ${active === key ? "border-brand-600 font-semibold text-brand-700" : "border-transparent text-ink-500 hover:text-ink-900"}`}>
              {t.tabs[key]}
            </Link>
          ))}
        </nav>
      </header>
      <RollOutbox t={dict.school.attendance.offline} />
      <ObsOutbox t={dict.teacher.observe.offline} />
      <CompOutbox t={dict.teacher.skills.offline} />
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}

async function SignOut({ locale, label }: { locale: Locale; label: string }) {
  if (!(await getSession())) return null;
  return (
    <form action={logout}>
      <input type="hidden" name="lang" value={locale} />
      <button type="submit" className="rounded-lg px-3 py-1.5 text-sm text-brand-700 hover:bg-brand-50">{label}</button>
    </form>
  );
}
