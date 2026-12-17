import { Suspense } from "react";
import { connection } from "next/server";
import { AdmissionShell } from "@/components/admission-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAdmissionInfo } from "@/lib/admission";
import { formatMoney } from "@/lib/format";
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
  const money = (n: number) => formatMoney(n, info?.currency, locale);
  return (
    <AdmissionShell dict={dict} locale={locale} school={info?.school ?? ""} logo={!!info?.logo} path="/admission">
      <section className="rounded-card bg-white p-6 shadow-sm ring-1 ring-sand-200 sm:p-8">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        {!info || !info.open || !info.year ? (
          <p className="mt-3 text-sm text-ink-500">{t.closed}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-500">{t.intro.replace("{year}", info.year.name)}</p>
            {info.note && <p dir="auto" className="mt-4 whitespace-pre-line rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{info.note}</p>}
            <div className="mt-6">
              <AdmissionForm t={t} locale={locale} info={{
                levels: info.levels.map((l) => ({ id: l.id, name: l.name, full: l.full,
                  fees: t.levelFees.replace("{registration}", money(l.registration)).replace("{tuition}", money(l.tuition)) })),
                transport: info.transport ? money(info.transport_fee) : null, canteen: info.canteen ? money(info.canteen_fee) : null,
              }} />
            </div>
          </>
        )}
      </section>
      <p className="mt-4 text-center text-sm text-ink-500">
        {t.already} <a href={`/${locale}/admission/status`} className="font-semibold text-brand-700 hover:underline">{t.follow}</a>
      </p>
    </AdmissionShell>
  );
}
