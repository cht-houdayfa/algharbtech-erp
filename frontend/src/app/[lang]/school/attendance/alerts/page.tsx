import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAbsenceDesk, type AbsenceAlert } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { CalledButton, DecideReason } from "./forms";

export default async function AbsenceAlertsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school.attendance;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/attendance/alerts">
      <SchoolTabs dict={dict} locale={locale} active="attendance" />
      <Link href={`/${locale}/school/attendance`} className="text-sm text-brand-700 hover:underline"><span className="inline-block rtl:rotate-180">←</span> {t.title}</Link>
      <h1 className="mt-2 text-2xl font-bold">{t.alerts.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.alerts.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const STATE_TONES = { none: "neutral", pending: "neutral", push: "success", email: "success", unreached: "warning" } as const;

function Pupil({ dict, locale, a, withDate }: { dict: Dictionary; locale: Locale; a: AbsenceAlert; withDate?: boolean }) {
  const s = dict.school.attendance;
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <Link href={`/${locale}/school/students/${a.student_id}`} className="font-semibold text-brand-700 hover:underline">{a.name}</Link>
      <span className="text-xs text-ink-500"><bdi>{a.class_name}</bdi>{withDate && <> · <bdi>{formatDate(a.date, locale)}</bdi></>}</span>
      {!withDate && <Badge tone={a.kind === "absent" ? "danger" : a.kind === "late" ? "warning" : "success"}>{s.statuses[a.kind]}</Badge>}
    </span>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.attendance.alerts;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : "";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getAbsenceDesk(locale, key, date));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/attendance/alerts`;
  const back = `${base}?date=${d.date}`;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <Card className={d.reasons.length > 0 ? "ring-warning-700" : ""}>
        <h2 className="font-semibold">{k.reasons}</h2>
        <p className="mb-3 mt-1 text-xs text-ink-500">{k.reasonsHelp}</p>
        {d.reasons.length === 0 ? <p className="text-sm text-ink-500">{k.noReasons}</p> : (
          <ul className="divide-y divide-sand-200">
            {d.reasons.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 py-3">
                <Pupil dict={dict} locale={locale} a={a} withDate />
                <p dir="auto" className="rounded-xl bg-sand-100 px-3 py-2 text-sm">{a.family_reason}</p>
                <DecideReason t={t} locale={locale} alert={a.id} back={back} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <form action={base} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-ink-500">{t.attendance.date}</span>
          <input name="date" type="date" dir="ltr" max={d.today} defaultValue={d.date} className={`${inputClass} w-44`} />
        </label>
        <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
      </form>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className={`h-fit ${d.to_call.length > 0 ? "ring-warning-700" : ""}`}>
          <h2 className="font-semibold">{k.toCall}</h2>
          <p className="mb-3 mt-1 text-xs text-ink-500">{k.toCallHelp}</p>
          {d.to_call.length === 0 ? <p className="text-sm text-ink-500">{k.noneToCall}</p> : (
            <ul className="divide-y divide-sand-200">
              {d.to_call.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex flex-col gap-1">
                    <Pupil dict={dict} locale={locale} a={a} />
                    {a.kind === "present" && <span className="text-xs text-warning-700">{k.callToCorrect}</span>}
                    <span className="flex flex-wrap gap-3 text-sm">
                      <span className="text-ink-500">{a.guardian_name}</span>
                      {[a.phone, a.phone2].filter(Boolean).map((p) => <a key={p} href={`tel:${p.replace(/\s/g, "")}`} dir="ltr" className="font-semibold text-brand-700 hover:underline">{p}</a>)}
                      {!a.phone && !a.phone2 && <Link href={`/${locale}/school/students/${a.student_id}`} className="text-danger-700 hover:underline">{k.noPhone}</Link>}
                    </span>
                  </span>
                  <CalledButton t={t} locale={locale} alert={a.id} back={back} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{k.dayAlerts.replace("{date}", formatDate(d.date, locale))}</h2>
          {d.alerts.length === 0 ? <p className="text-sm text-ink-500">{k.noAlerts}</p> : (
            <ul className="divide-y divide-sand-100">
              {d.alerts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Pupil dict={dict} locale={locale} a={a} />
                  <span className="flex items-center gap-2 text-xs text-ink-500">
                    {a.called_by ? k.calledBy.replace("{name}", a.called_by) : a.told_at && a.state !== "pending" && a.state !== "unreached" && <bdi dir="ltr">{a.told_at.slice(11)}</bdi>}
                    <Badge tone={a.called_by ? "success" : STATE_TONES[a.state]}>{k.states[a.state]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {d.decided.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold">{k.decided}</h2>
          <ul className="divide-y divide-sand-100">
            {d.decided.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 py-3">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <Pupil dict={dict} locale={locale} a={a} withDate />
                  <span className="flex items-center gap-2 text-xs text-ink-500">{a.decided_by}<Badge tone={a.reason_state === "accepted" ? "success" : "danger"}>{k.decisions[a.reason_state ?? "asked"]}</Badge></span>
                </span>
                <p dir="auto" className="text-sm">{a.family_reason}</p>
                {a.answer && <p dir="auto" className="text-xs text-ink-500">{k.answered.replace("{answer}", a.answer)}</p>}
                <details className="text-sm"><summary className="w-fit cursor-pointer text-xs font-semibold text-brand-700 hover:underline">{k.change}</summary>
                  <div className="mt-2"><DecideReason t={t} locale={locale} alert={a.id} back={back} decided={a.reason_state === "accepted" ? "accepted" : "refused"} /></div></details>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
