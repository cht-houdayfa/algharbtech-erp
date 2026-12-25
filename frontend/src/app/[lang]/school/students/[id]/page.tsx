import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSetup, getStudent } from "@/lib/school";
import { DECISION_TONE, paymentTone } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { IssueLeavingButton, LeaveForm } from "../leave-form";
import { StudentForm } from "../student-form";

type Params = Promise<{ id: string }>;

export default async function StudentPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/students">
      <SchoolTabs dict={dict} locale={locale} active="students" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const id = Number((await params).id);
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getStudent(locale, key, id), getSetup(locale, key)]));
  if ("denied" in res) return res.denied;
  const [s, setup] = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, setup.currency, locale)}</bdi>;
  const month = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-MA-u-nu-latn" : locale, { month: "short", year: "numeric" }).format(new Date(iso));
  return (
    <>
      <div className="mb-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{s.name}</h1>
        <Badge tone={s.state === "enrolled" ? "success" : "neutral"}>{t.students.state[s.state]}</Badge>
      </div>
      <p className="mb-6 text-sm text-ink-500">
        {s.class_name ? <><bdi>{s.class_name}</bdi> · {s.level_name} · <bdi>{s.year_name}</bdi></> : t.students.noClass}
        {s.massar_code && <> · <span dir="ltr" className="font-mono">{s.massar_code}</span></>}
        {s.state === "left" && s.leave_date && <> · {t.detail.leftOn} <bdi>{formatDate(s.leave_date, locale)}</bdi></>}
      </p>
      <DoneNote t={t} done={sp.done} />
      <div className="mb-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-4 font-semibold">{t.detail.fees}</h2>
          {s.charges.length === 0 ? <p className="text-sm text-ink-500">{t.detail.noFees}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 text-start font-medium">{t.billing.month}</th>
                    <th className="py-2 text-start font-medium">{t.billing.fee}</th>
                    <th className="py-2 text-end font-medium">{t.billing.amount}</th>
                    <th className="py-2 text-end font-medium">{t.billing.discount}</th>
                    <th className="py-2 text-end font-medium">{t.billing.net}</th>
                    <th className="py-2 ps-4 text-start font-medium">{t.billing.invoice}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.charges.map((c) => (
                    <tr key={c.id} className={`border-b border-sand-100 last:border-0 ${c.invoice_state === "cancel" ? "text-ink-500 line-through" : ""}`}>
                      <td className="py-2">{month(c.month)}</td>
                      <td className="py-2">{t.fees[c.kind]}</td>
                      <td className="py-2 text-end tabular-nums">{money(c.amount)}</td>
                      <td className="py-2 text-end tabular-nums">{c.discount ? <bdi>{c.discount} %</bdi> : "—"}</td>
                      <td className="py-2 text-end font-semibold tabular-nums">{money(c.net)}
                        {(c.credited ?? 0) > 0 && <span className="block text-xs font-normal text-ink-500">{dict.credit.credited} {money(-c.credited!)}</span>}</td>
                      <td className="whitespace-nowrap py-2 ps-4">
                        {c.invoice_id && <Link href={`/${locale}/invoices/${c.invoice_id}`} className="text-brand-700 hover:underline"><bdi>{c.invoice}</bdi></Link>}
                        {c.invoice_state === "posted" && <span className="ms-2"><Badge tone={paymentTone(c.payment_state)}>{t.paymentStates[c.payment_state as keyof typeof t.paymentStates] ?? c.payment_state}</Badge></span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">{t.detail.family}</h2>
            <Link href={`/${locale}/school/families/${s.guardian.id}`} className="font-medium text-brand-700 hover:underline">{s.guardian.name}</Link>
            {s.guardian.relation && <span className="ms-2 text-sm text-ink-500">{t.guardians.relations[s.guardian.relation]}</span>}
            {s.guardian.phone && <p className="text-sm text-ink-500" dir="ltr">{s.guardian.phone}</p>}
            {s.guardian.email && <p className="text-sm text-ink-500" dir="ltr">{s.guardian.email}</p>}
            {s.guardian.second?.name && (
              <p className="mt-2 text-sm"><span className="font-medium">{s.guardian.second.name}</span>
                {s.guardian.second.relation && <span className="ms-2 text-ink-500">{t.guardians.relations[s.guardian.second.relation]}</span>}
                {s.guardian.second.phone && <bdi dir="ltr" className="block text-ink-500">{s.guardian.second.phone}</bdi>}</p>
            )}
            {s.siblings.length > 0 && (
              <div className="mt-3 border-t border-sand-100 pt-3">
                <p className="mb-1 text-xs text-ink-500">{t.detail.siblings}</p>
                {s.siblings.map((b) => (
                  <Link key={b.id} href={`/${locale}/school/students/${b.id}`} className="block text-sm hover:underline">{b.name}{b.class_name && <span className="text-ink-500"> · <bdi>{b.class_name}</bdi></span>}</Link>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-1 font-semibold">{t.health.title}</h2>
            <p className="mb-2 text-xs text-ink-500">{t.health.cardHelp}</p>
            <Link href={`/${locale}/school/health/${s.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{t.health.open}</Link>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">{t.detail.contracts}</h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
              <Link href={`/${locale}/school/contracts`} className="text-brand-700 hover:underline">{t.contracts.nav.contracts}</Link>
              <Link href={`/${locale}/school/documents`} className="text-brand-700 hover:underline">{t.contracts.nav.documents}</Link>
            </div>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{t.detail.reportCards}</h2>
            {!s.class_name ? <p className="text-sm text-ink-500">{t.detail.noClassYet}</p> : (
              <ul className="divide-y divide-sand-100">
                {s.terms.map((r) => (
                  <li key={r.term} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span>{t.grades.terms[r.term]}{r.average !== null && <span className="ms-2 font-semibold tabular-nums"><bdi>{r.average.toFixed(2)} / {r.scale ?? 20}</bdi></span>}</span>
                    <a href={`/${locale}/school/report-card/${s.id}/${r.term}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.grades.reportCard}</a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{t.yearEnd.history}</h2>
              {s.class_name && <a href={`/${locale}/school/certificate/${s.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.yearEnd.certificate}</a>}
            </div>
            {(s.history ?? []).length === 0 ? <p className="text-sm text-ink-500">{t.yearEnd.noHistory}</p> : (
              <ul className="divide-y divide-sand-100 text-sm">
                {s.history.map((h) => (
                  <li key={h.year_name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><bdi className="font-semibold">{h.year_name}</bdi> · <bdi>{h.class_name}</bdi>{h.average !== null && <span className="ms-2 tabular-nums text-ink-500"><bdi>{h.average.toFixed(2)} / 20</bdi>{h.rank && <> · {h.rank}/{h.size}</>}</span>}</span>
                    <span className="flex items-center gap-1"><Badge tone={DECISION_TONE[h.decision]}>{t.yearEnd.decisions[h.decision]}</Badge>{h.next_class_name && <bdi className="text-xs text-ink-500">→ {h.next_class_name}</bdi>}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{t.detail.attendance}</h2>
            <div className="mb-3 grid grid-cols-3 gap-2 text-center">
              <div><p className="text-xl font-bold tabular-nums">{s.absent}</p><p className="text-xs text-ink-500">{t.detail.absent}</p></div>
              <div><p className={`text-xl font-bold tabular-nums ${s.unjustified > 0 ? "text-danger-700" : ""}`}>{s.unjustified}</p><p className="text-xs text-ink-500">{t.detail.unjustified}</p></div>
              <div><p className="text-xl font-bold tabular-nums">{s.late}</p><p className="text-xs text-ink-500">{t.detail.late}</p></div>
            </div>
            {s.absences.length === 0 ? <p className="text-sm text-ink-500">{t.detail.noAbsences}</p> : (
              <ul className="divide-y divide-sand-100 text-sm">
                {s.absences.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span><bdi>{formatDate(a.date, locale)}</bdi>{a.reason && <span className="text-xs text-ink-500"> · {a.reason}</span>}</span>
                    <span className="flex gap-1">
                      <Badge tone={a.kind === "late" ? "warning" : "danger"}>{t.attendance.statuses[a.kind]}</Badge>
                      {a.kind === "absent" && <Badge tone={a.justified ? "success" : "neutral"}>{a.justified ? t.attendance.justified : t.detail.unjustifiedOne}</Badge>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {(s.state === "left" || s.leavings.length > 0) && (
            <Card>
              <h2 id="leaving" className="mb-1 font-semibold">{t.leaving.title}</h2>
              <p className="mb-3 text-xs text-ink-500">{t.leaving.help}</p>
              {s.leavings.length > 0 && (
                <ul className="mb-3 divide-y divide-sand-100 text-sm">
                  {s.leavings.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span><bdi dir="ltr" className="font-mono">{c.number}</bdi><span className="block text-xs text-ink-500">{t.detail.leftOn} <bdi>{formatDate(c.leave_date, locale)}</bdi></span></span>
                      <span className="flex items-center gap-2 text-xs font-semibold">
                        <span className="text-ink-500">{t.leaving.print}</span>
                        {(["ar", "fr", "en"] as const).map((l) => <a key={l} href={`/${locale}/school/leaving/${c.id}/pdf?doc=${l}`} className="text-brand-700 hover:underline">{localeMeta[l].label}</a>)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {s.state === "left" && !s.leavings.some((c) => c.leave_date === s.leave_date) && <IssueLeavingButton t={t} locale={locale} student={s.id} />}
            </Card>
          )}
          <Card><LeaveForm t={t} locale={locale} student={s.id} left={s.state === "left"} /></Card>
        </div>
      </div>
      <h2 className="mb-4 text-lg font-semibold">{t.detail.edit}</h2>
      <StudentForm t={t} locale={locale} classes={setup.classes} initial={s} />
    </>
  );
}
