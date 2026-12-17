import Link from "next/link";
import type { ReactNode } from "react";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

/** Frame of a school's public admission pages: the school's name, not the software's, and the language switch. */
export function AdmissionShell({ dict, locale, school, logo = false, path, children }: {
  dict: Dictionary; locale: Locale; school: string; logo?: boolean; path: string; children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-sand-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <header className="mb-6 flex items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- the school's own logo, served by /api/school-logo
            <img src="/api/school-logo" alt="" className="size-14 shrink-0 rounded-xl bg-white object-contain p-1 ring-1 ring-sand-200" />
          ) : (
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-600 text-lg font-bold text-white">
              {(school || dict.admission.title).trim().charAt(0)}
            </span>
          )}
          <div>
            <p className="text-lg font-bold text-ink-900"><bdi>{school || dict.admission.title}</bdi></p>
            <p className="text-sm text-ink-500">{dict.admission.tagline}</p>
          </div>
        </header>
        {children}
        <nav aria-label={dict.app.language} className="mt-8 flex justify-center gap-4 text-sm">
          {locales.map((l) => (
            <Link key={l} href={`/${l}${path}`} lang={l} hrefLang={l}
              className={l === locale ? "font-semibold text-ink-900" : "text-ink-500 hover:text-ink-900"}>
              {localeMeta[l].label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
