import { Suspense } from "react";
import { connection } from "next/server";
import { AdmissionShell } from "@/components/admission-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAdmissionInfo } from "@/lib/admission";
import { AdmissionForm } from "./admission-form";

export default async function AdmissionPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Suspense fallback={<main className="min-h-screen bg-sand-50" />}>
      <View dict={dict} locale={locale} />
    </Suspense>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.admission;
  const info = await getAdmissionInfo(locale);
  return (
    <AdmissionShell dict={dict} locale={locale} school={info?.school ?? ""} logo={!!info?.logo} path="/admission">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card bg-white px-6 py-4 shadow-sm ring-1 ring-sand-200 sm:px-8">
        <p className="text-sm text-ink-700">{t.already}</p>
        <a href={`/${locale}/admission/status`} className="inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-700 ring-1 ring-brand-600 transition hover:bg-brand-50">{t.follow}</a>
      </div>
      <section className="rounded-card bg-white p-6 shadow-sm ring-1 ring-sand-200 sm:p-8">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        {!info || !info.open || !info.year ? (
          <p className="mt-3 text-sm text-ink-500">{t.closed}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-500">{t.intro.replace("{year}", `\u2068${info.year.name}\u2069`)}</p>
            {info.note && <p dir="auto" className="mt-4 whitespace-pre-line rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{info.note}</p>}
            <div className="mt-6">
              <AdmissionForm t={t} locale={locale} info={{
                levels: info.levels.map((l) => ({ id: l.id, name: l.name, full: l.full })),
                transport: info.transport, canteen: info.canteen,
                privacy: info.privacy ?? [], details: info.privacy_details ?? [],
              }} />
            </div>
          </>
        )}
      </section>
    </AdmissionShell>
  );
}
