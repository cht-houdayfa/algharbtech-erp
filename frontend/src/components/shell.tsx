import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { InstallButton } from "./pwa";
import { PushButton } from "./push-button";
import { RollOutbox } from "./roll-outbox";
import { CompanyName, UserMenu } from "./user-menu";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { editionNav, editionQuick, isGroceryEdition, type NavKey } from "@/lib/edition";

const navItems = editionNav();
// The phone's bottom bar: the most used screens, the rest under "More".
const quick = editionQuick();
const hrefs: Partial<Record<NavKey, string>> = {
  dashboard: "", crm: "/crm", invoices: "/invoices", collection: "/collection", sales: "/sales", pos: "/pos", debts: "/debts", purchases: "/purchases", approvals: "/approvals", inventory: "/inventory", manufacturing: "/manufacturing", projects: "/projects", school: "/school", import: "/import", accounting: "/bank", payroll: "/payroll", attendance: "/attendance", selfService: "/self-service", subscription: "/subscription", settings: "/settings",
};

export function Shell({ locale, dict, active, path, children }: {
  locale: Locale; dict: Dictionary; active: string; path: string; children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 flex-col gap-1 bg-brand-900 p-4 text-brand-100 lg:flex">
        <div className="mb-6 flex items-center gap-3 px-2">
          <div className="grid size-10 place-items-center rounded-xl bg-accent-500 text-lg font-bold text-white">غ</div>
          <div>
            <p className="font-bold text-white">{dict.app.name}</p>
            <p className="text-xs text-brand-100/70">
              <Suspense fallback={null}><CompanyName fallback={dict.app.company} /></Suspense>
            </p>
          </div>
        </div>
        {navItems.map((key) => {
          const href = hrefs[key];
          const cls = `rounded-xl px-3 py-2 text-sm ${active === key ? "bg-white/10 font-semibold text-white" : "hover:bg-white/5"}`;
          return href !== undefined ? (
            <Link key={key} href={`/${locale}${href}`} className={cls}>{dict.nav[key]}</Link>
          ) : (
            <span key={key} className={`${cls} cursor-default opacity-60`}>{dict.nav[key]}</span>
          );
        })}
        {!isGroceryEdition() && <Link href={`/${locale}/design-system`} className={`mt-auto rounded-xl px-3 py-2 text-sm ${active === "designSystem" ? "bg-white/10 font-semibold text-white" : "hover:bg-white/5"}`}>
          {dict.nav.designSystem}
        </Link>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-1 border-b border-sand-200 bg-white px-3 py-2 sm:gap-4 sm:px-6 sm:py-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-500 font-bold text-white lg:hidden">غ</div>
          <input aria-label={dict.app.search} placeholder={dict.app.search} className="hidden w-full max-w-sm rounded-xl bg-sand-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 sm:block" />
          <InstallButton t={dict.pwa} compact className="text-brand-700 hover:bg-brand-50" />
          <PushButton t={dict.push} lang={locale} compact className="text-brand-700 hover:bg-brand-50" />
          <nav aria-label={dict.app.language} className="ms-auto flex gap-1 rounded-xl bg-sand-100 p-1 text-xs sm:text-sm">
            {locales.map((l) => (
              <Link key={l} href={`/${l}${path}`} hrefLang={l} lang={l} aria-label={localeMeta[l].label}
                className={`rounded-lg px-2 py-1 sm:px-3 ${l === locale ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                <span className="sm:hidden">{l.toUpperCase()}</span>
                <span className="hidden sm:inline">{localeMeta[l].label}</span>
              </Link>
            ))}
          </nav>
          <Suspense>
            <UserMenu locale={locale} dict={dict} />
          </Suspense>
        </header>
        <RollOutbox t={dict.school.attendance.offline} />
        <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8">{children}</main>
      </div>
      <nav aria-label={dict.nav.menu} className="fixed inset-x-0 bottom-0 z-40 border-t border-sand-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="grid grid-cols-5 text-[11px]">
          {quick.map(([key, icon]) => (
            <li key={key}>
              <Link href={`/${locale}${hrefs[key]}`} aria-current={active === key ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 py-2 ${active === key ? "font-semibold text-brand-700" : "text-ink-500"}`}>
                <span aria-hidden className="text-lg leading-none">{icon}</span>
                <span className="max-w-full truncate tracking-tight">{dict.nav[key]}</span>
              </Link>
            </li>
          ))}
          <li>
            <details className="group">
              <summary className={`flex cursor-pointer list-none flex-col items-center gap-0.5 px-1 py-2 ${quick.some(([k]) => k === active) ? "text-ink-500" : "font-semibold text-brand-700"}`}>
                <span aria-hidden className="text-lg leading-none">☰</span>
                <span>{dict.nav.more}</span>
              </summary>
              <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-h-[70vh] overflow-y-auto rounded-t-2xl border-t border-sand-200 bg-white p-3 shadow-lg">
                <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
                  {navItems.map((key) => {
                    const href = hrefs[key];
                    return href === undefined ? null : (
                      <Link key={key} href={`/${locale}${href}`}
                        className={`rounded-xl px-3 py-2.5 ${active === key ? "bg-brand-50 font-semibold text-brand-700" : "hover:bg-sand-100"}`}>
                        {dict.nav[key]}
                      </Link>
                    );
                  })}
                  <Link href={`/${locale}/me`} className="rounded-xl px-3 py-2.5 hover:bg-sand-100">{dict.app.myRequests}</Link>
                </div>
              </div>
            </details>
          </li>
        </ul>
      </nav>
    </div>
  );
}
