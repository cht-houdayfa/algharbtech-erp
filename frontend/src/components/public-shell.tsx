import Link from "next/link";
import type { ReactNode } from "react";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

/** Frame of the public pages (pricing, signup, sign-in): brand, links and language switch. */
export function PublicShell({ dict, locale, path, wide = false, children }: {
  dict: Dictionary; locale: Locale; path: string; wide?: boolean; children: ReactNode;
}) {
  const t = dict.saas.nav;
  return (
    <main className="min-h-screen bg-brand-900 px-6 py-8">
      <div className={`mx-auto ${wide ? "max-w-5xl" : "max-w-xl"}`}>
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4 text-white">
          <Link href={`/${locale}/pricing`} className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-accent-500 text-xl font-bold">غ</span>
            <span>
              <span className="block text-lg font-bold">{dict.app.name}</span>
              <span className="block text-sm text-brand-100/80">{dict.app.tagline}</span>
            </span>
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href={`/${locale}/pricing`} className="text-brand-100/80 hover:text-white">{t.pricing}</Link>
            <Link href={`/${locale}/login`} className="text-brand-100/80 hover:text-white">{t.login}</Link>
            <Link href={`/${locale}/signup`} className="rounded-xl bg-accent-500 px-3 py-2 font-semibold text-white hover:opacity-90">{t.signup}</Link>
          </nav>
        </header>
        {children}
        <nav aria-label={dict.app.language} className="mt-8 flex justify-center gap-4 text-sm">
          {locales.map((l) => (
            <Link key={l} href={`/${l}${path}`} lang={l} hrefLang={l}
              className={l === locale ? "font-semibold text-white" : "text-brand-100/70 hover:text-white"}>
              {localeMeta[l].label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
