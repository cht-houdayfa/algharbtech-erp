import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { formatDateTime } from "@/lib/format";
import { getSchoolContract } from "@/lib/school";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { ContractBadge, ContractView } from "../common";
import { CancelContractButton, IssueContractsButton, PaperSignForm } from "../forms";

type Params = Promise<{ lang: string; id: string }>;

export default async function ContractPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/contracts">
      <SchoolTabs dict={dict} locale={locale} active="contracts" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.contracts;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolContract(locale, key, Number(id)));
  if ("denied" in res) return res.denied;
  const c = res.data;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Casablanca" });
  return (
    <div className="flex flex-col gap-5">
      <Link href={`/${locale}/school/contracts`} className="text-sm text-ink-500 hover:underline">← {k.title}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold"><bdi>{c.content.pupil}</bdi> · <bdi>{c.year}</bdi></h1>
        <ContractBadge dict={dict} state={c.state} />
      </div>
      <DoneNote t={t} done={sp.done} />
      {!c.intact && <p role="alert" className="rounded-xl bg-danger-100 px-4 py-2.5 text-sm text-danger-700">{k.tampered}</p>}
      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <Card><ContractView dict={dict} locale={locale} lang={c.lang} c={c.content} clauses={c.clauses} hash={c.hash}
          signed={c.state === "signed" ? { name: c.signer_name, on: c.signed_on, method: c.sign_method } : null} /></Card>
        <div className="flex flex-col gap-4">
          <Card>
            <a href={`/${locale}/school/contracts/${c.id}/pdf`} className="text-sm font-semibold text-brand-700 hover:underline">{k.pdf}</a>
            <ul className="mt-3 flex flex-col gap-1 text-xs text-ink-500">
              {c.issued_on && <li>{k.issuedOn} <bdi>{formatDateTime(c.issued_on, locale)}</bdi>{c.issued_by && <> · {c.issued_by}</>}</li>}
              {c.reminded_on && <li>{k.remindedOn} <bdi>{formatDateTime(c.reminded_on, locale)}</bdi></li>}
              {c.signer_ip && <li>IP <span dir="ltr">{c.signer_ip}</span></li>}
              {c.recorded_by && <li>{k.recordedBy} {c.recorded_by}</li>}
            </ul>
          </Card>
          {c.state === "sent" && (
            <Card>
              <h2 className="mb-1 font-semibold">{k.paperTitle}</h2>
              <p className="mb-3 text-xs text-ink-500">{k.paperHelp}</p>
              <PaperSignForm t={t} locale={locale} contract={c.id} guardian={c.content.guardian} today={today} />
            </Card>
          )}
          {c.state !== "cancelled" && (
            <Card className="flex flex-col gap-3">
              {c.state === "sent" && <><p className="text-xs text-ink-500">{k.reissueHelp}</p>
                <IssueContractsButton t={t} locale={locale} year={c.year_id} student={c.student_id} label={k.reissue} /></>}
              <CancelContractButton t={t} locale={locale} contract={c.id} />
            </Card>
          )}
          {c.history.length > 0 && (
            <Card>
              <h2 className="mb-2 font-semibold">{k.history}</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {c.history.map((h) => <li key={h.id} className="flex items-center justify-between gap-2">
                  <Link href={`/${locale}/school/contracts/${h.id}`} className="hover:underline"><bdi>{h.year}</bdi></Link><ContractBadge dict={dict} state={h.state} /></li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
