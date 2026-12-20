import { Suspense } from "react";
import { connection } from "next/server";
import { AdmissionShell } from "@/components/admission-shell";
import { Badge } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAdmissionInfo, getAdmissionStatus } from "@/lib/admission";
import { formatDate } from "@/lib/format";
import { ADMISSION_TONES } from "@/lib/school-query";
import { requestBaseUrl } from "@/lib/tenant";
import { CopyLink } from "@/components/copy-link";

type Search = Promise<Record<string, string | string[] | undefined>>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function AdmissionStatusPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Suspense fallback={<main className="min-h-screen bg-sand-50" />}>
      <View dict={dict} locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.admission;
  const sp = await searchParams;
  const ref = str(sp.ref).slice(0, 40);
  const token = str(sp.token).slice(0, 64);
  const sent = str(sp.sent);
  const [status, info] = await Promise.all([
    ref && token ? getAdmissionStatus(locale, ref, token) : Promise.resolve(null),
    getAdmissionInfo(locale),
  ]);
  const query = ref && token ? `?${new URLSearchParams({ ref, token })}` : "";
  const link = `${await requestBaseUrl()}/${locale}/admission/status${query}`;
  return (
    <AdmissionShell dict={dict} locale={locale} school={(status?.ok && status.school) || info?.school || ""} logo={!!info?.logo} path={`/admission/status${query}`}>
      <section className="rounded-card bg-white p-6 shadow-sm ring-1 ring-sand-200 sm:p-8">
        <h1 className="text-2xl font-bold">{t.statusTitle}</h1>
        {!status?.ok ? (
          <p className="mt-3 text-sm text-ink-500">{ref || token ? t.statusInvalid : t.statusHow}</p>
        ) : (
          <div className="mt-4 flex flex-col gap-5">
            {sent && (
              <div role="status" className="rounded-xl bg-success-100 p-4 text-sm text-success-700">
                <p className="font-semibold">{t.sent}</p>
                <p className="mt-1">{sent === "email" ? t.sentEmail : t.sentKeep}</p>
                <div className="mt-3"><CopyLink url={link} label={t.copy} copied={t.copied} /></div>
              </div>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-ink-500">{t.reference}</dt><dd dir="ltr" className="text-start font-semibold tabular-nums"><bdi>{status.ref}</bdi></dd>
              <dt className="text-ink-500">{t.childName}</dt><dd className="font-medium">{status.child_name}</dd>
              <dt className="text-ink-500">{t.level}</dt><dd>{status.level_name} · <bdi>{status.year_name}</bdi></dd>
              <dt className="text-ink-500">{t.receivedOn}</dt><dd>{formatDate(status.date, locale)}</dd>
              <dt className="text-ink-500">{t.status}</dt><dd><Badge tone={ADMISSION_TONES[status.state]}>{t.states[status.state]}</Badge></dd>
            </dl>
            <p className="rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink-700">
              {status.state === "waitlist" && status.position
                ? t.explain.waitlist.replace("{n}", String(status.position))
                : status.state === "accepted"
                  ? t.explain.accepted.replace("{class}", status.class_name)
                  : t.explain[status.state]}
              {status.state === "refused" && status.reason && <span className="mt-2 block whitespace-pre-line">{status.reason}</span>}
            </p>
          </div>
        )}
      </section>
      {info?.open && (
        <p className="mt-4 text-center text-sm text-ink-500">
          <a href={`/${locale}/admission`} className="font-semibold text-brand-700 hover:underline">{t.another}</a>
        </p>
      )}
    </AdmissionShell>
  );
}
