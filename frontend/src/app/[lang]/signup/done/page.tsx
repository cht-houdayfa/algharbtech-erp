import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";

// Only reached when this server serves a single company (no TENANT_MODE): in multi-company
// mode the signup sends the visitor straight to the sign-in page at the company's own address.
export default async function SignupDonePage({ searchParams }: PageProps<"/[lang]/signup/done">) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.saas.done;
  return (
    <PublicShell dict={dict} locale={locale} path="/signup/done">
      <section className="rounded-card bg-white p-8 shadow-xl">
        <div aria-hidden className="mb-4 grid size-12 place-items-center rounded-full bg-success-100 text-2xl text-success-700">✓</div>
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <Suspense fallback={<p className="mt-3 h-12" />}>
          <Body t={t} locale={locale} searchParams={searchParams} />
        </Suspense>
        <p className="mt-4 rounded-xl bg-sand-100 px-3 py-2 text-xs text-ink-500">{t.devNote}</p>
        <Link href={`/${locale}/login`} className="mt-6 inline-flex rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {t.login}
        </Link>
      </section>
    </PublicShell>
  );
}

async function Body({ t, locale, searchParams }: {
  t: Dictionary["saas"]["done"]; locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const db = typeof query.db === "string" ? query.db.slice(0, 30) : "";
  const until = typeof query.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.until) ? query.until : "";
  return <p className="mt-3 text-ink-700">{t.body.replace("{db}", db).replace("{date}", until ? formatDate(until, locale) : "—")}</p>;
}
