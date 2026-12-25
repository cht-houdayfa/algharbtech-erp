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
import { getSchoolDocs, listStudents } from "@/lib/school";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ContractsNav } from "../contracts/common";
import { DocRequestForm, DocStateButton } from "../contracts/forms";

export default async function Page({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.contracts;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/documents">
      <SchoolTabs dict={dict} locale={locale} active="contracts" />
      <h1 className="text-2xl font-bold">{k.docsTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.docsIntro}</p>
      <ContractsNav dict={dict} locale={locale} active="documents" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.contracts;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const status = ["open", "done", "cancelled"].includes(str(sp.status)) ? str(sp.status) : "open";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getSchoolDocs(locale, key, status), listStudents(locale, key, "", null, "all")]));
  if ("denied" in res) return res.denied;
  const [d, pupils] = res.data;
  const base = `/${locale}/school/documents`;
  return (
    <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
      <div className="flex flex-col gap-4">
        <DoneNote t={t} done={sp.done} />
        <div className="grid grid-cols-2 gap-3">
          <Card><p className="text-2xl font-bold tabular-nums">{d.open}</p><p className="text-xs text-ink-500">{k.openCount}</p></Card>
          <Card><p className={`text-2xl font-bold tabular-nums ${d.overdue ? "text-danger-700" : ""}`}>{d.overdue}</p><p className="text-xs text-ink-500">{k.overdueCount}</p></Card>
        </div>
        <nav className="flex flex-wrap gap-1 text-sm">
          {(["open", "done", "cancelled"] as const).map((s) => (
            <Link key={s} href={`${base}?status=${s}`} aria-current={status === s ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${status === s ? "bg-white font-semibold shadow-sm ring-1 ring-sand-200" : "text-ink-500 hover:text-ink-900"}`}>{k.docStates[s]}</Link>
          ))}
        </nav>
        <Card>
          {d.requests.length === 0 ? <p className="text-sm text-ink-500">{k.noRequests}</p> : (
            <ul className="divide-y divide-sand-100">
              {d.requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                    <span className="font-medium">{k.docKinds[r.kind]} · <Link href={`/${locale}/school/students/${r.student_id}`} className="hover:underline"><bdi>{r.pupil}</bdi></Link>
                      {r.class_name && <span className="text-ink-500"> · <bdi>{r.class_name}</bdi></span>}</span>
                    {r.note && <span className="text-ink-500">{r.note}</span>}
                    <span className="text-xs text-ink-500">{r.by_family ? k.byFamily : k.byOffice} · <bdi>{formatDateTime(r.requested_on, locale)}</bdi></span>
                    {r.status === "open" && <span className={`text-xs font-semibold ${r.overdue ? "text-danger-700" : "text-ink-700"}`}>
                      {(r.overdue ? k.overdue : k.deadline).replace("{date}", formatDateTime(r.deadline, locale))}</span>}
                    {r.status === "done" && r.done_on && <span className="text-xs text-success-700">{k.doneOn.replace("{date}", formatDateTime(r.done_on, locale))}{r.done_by && <> · {r.done_by}</>}</span>}
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    {r.kind === "leaving" && <Link href={`/${locale}/school/students/${r.student_id}#leaving`} className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">{t.leaving.title}</Link>}
                    {r.kind === "certificate" && <a href={`/${locale}/school/certificate/${r.student_id}`} className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">{k.printCertificate}</a>}
                    {r.status === "open" && <><DocStateButton t={t} locale={locale} request={r.id} state="done" label={k.markDone} />
                      <DocStateButton t={t} locale={locale} request={r.id} state="cancelled" label={k.cancelRequest} /></>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card className="h-fit">
        <h2 className="mb-1 font-semibold">{k.newRequest}</h2>
        <p className="mb-3 text-xs text-ink-500">{k.newRequestHelp}</p>
        <DocRequestForm t={t} locale={locale} kinds={d.kinds} pupils={pupils.map((p) => ({ id: p.id, name: p.name, class_name: p.class_name ?? "" }))} />
      </Card>
    </div>
  );
}
