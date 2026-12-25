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
                  fees: (l.insurance ? t.levelFeesInsured.replace("{insurance}", money(l.insurance)) : t.levelFees)
                    .replace("{registration}", money(l.registration)).replace("{tuition}", money(l.tuition)) })),
                transport: info.transport ? money(info.transport_fee) : null, canteen: info.canteen ? money(info.canteen_fee) : null,
                privacy: info.privacy ?? [],
              }} />
            </div>
          </>
        )}
      </section>
      {(info?.fees?.length ?? 0) > 0 && (
        <section className="mt-4 rounded-card bg-white p-6 shadow-sm ring-1 ring-sand-200 sm:p-8">
          <h2 className="text-lg font-semibold">{t.feesTitle}</h2>
          <p className="mb-3 mt-1 text-xs text-ink-500">{t.feesHelp}</p>
          {info!.fees!.map((y) => (
            <div key={y.year} className="mt-3 overflow-x-auto">
              <h3 className="mb-1 text-sm font-semibold"><bdi>{y.year}</bdi></h3>
              <table className="w-full text-sm">
                <thead><tr className="text-start text-xs text-ink-500">
                  <th className="py-1 text-start font-medium">{dict.school.contracts.level}</th>
                  <th className="py-1 text-end font-medium">{dict.school.contracts.feeCols.registration}</th>
                  <th className="py-1 text-end font-medium">{dict.school.contracts.feeCols.reregistration}</th>
                  {y.levels.some((l) => l.insurance) && <th className="py-1 text-end font-medium">{dict.school.contracts.feeCols.insurance}</th>}
                  <th className="py-1 text-end font-medium">{dict.school.contracts.feeCols.tuition}</th>
                </tr></thead>
                <tbody className="divide-y divide-sand-100">
                  {y.levels.map((l) => (
                    <tr key={l.name}>
                      <td className="py-1.5">{l.name}</td>
                      <td className="py-1.5 text-end tabular-nums"><bdi>{money(l.registration)}</bdi></td>
                      <td className="py-1.5 text-end tabular-nums"><bdi>{money(l.reregistration)}</bdi></td>
                      {y.levels.some((x) => x.insurance) && <td className="py-1.5 text-end tabular-nums"><bdi>{money(l.insurance)}</bdi></td>}
                      <td className="py-1.5 text-end tabular-nums"><bdi>{money(l.tuition)}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {info!.insurance && <p dir="auto" className="mt-4 text-xs text-ink-500">{dict.school.contracts.insurance}: {info!.insurance}</p>}
        </section>
      )}
      <p className="mt-4 text-center text-sm text-ink-500">
        {t.already} <a href={`/${locale}/admission/status`} className="font-semibold text-brand-700 hover:underline">{t.follow}</a>
      </p>
    </AdmissionShell>
  );
}
