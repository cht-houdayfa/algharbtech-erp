import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CompanyName, UserMenu } from "./user-menu";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

const navItems = ["dashboard", "crm", "sales", "pos", "invoices", "collection", "purchases", "approvals", "inventory", "manufacturing", "projects", "school", "import", "accounting", "payroll", "subscription", "settings"] as const;
const hrefs: Partial<Record<(typeof navItems)[number], string>> = {
  dashboard: "", crm: "/crm", invoices: "/invoices", collection: "/collection", sales: "/sales", pos: "/pos", purchases: "/purchases", approvals: "/approvals", inventory: "/inventory", manufacturing: "/manufacturing", projects: "/projects", school: "/school", import: "/import", accounting: "/bank", payroll: "/payroll", subscription: "/subscription", settings: "/settings",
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
        <Link href={`/${locale}/design-system`} className={`mt-auto rounded-xl px-3 py-2 text-sm ${active === "designSystem" ? "bg-white/10 font-semibold text-white" : "hover:bg-white/5"}`}>
          {dict.nav.designSystem}
        </Link>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-sand-200 bg-white px-6 py-3">
          <input aria-label={dict.app.search} placeholder={dict.app.search} className="w-full max-w-sm rounded-xl bg-sand-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          <nav aria-label={dict.app.language} className="ms-auto flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
            {locales.map((l) => (
              <Link key={l} href={`/${l}${path}`} hrefLang={l} lang={l}
                className={`rounded-lg px-3 py-1 ${l === locale ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                {localeMeta[l].label}
              </Link>
            ))}
          </nav>
          <Suspense>
            <UserMenu locale={locale} dict={dict} />
          </Suspense>
        </header>
        <main className="flex-1 p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
