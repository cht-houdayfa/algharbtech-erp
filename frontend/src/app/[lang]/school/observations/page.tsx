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
import { getFeatures, getObsCategories, getObsPupil, getObsSummary, getSetup } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { FeatureSwitch } from "../feature-switch";

export default async function ObservationsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/observations">
      <SchoolTabs dict={dict} locale={locale} active="observations" />
      <h1 className="text-2xl font-bold">{t.observations.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.observations.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.observations;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const from = isDate(str(sp.from)) ? str(sp.from) : undefined;
  const to = isDate(str(sp.to)) ? str(sp.to) : undefined;
  const { key } = await requireSession(locale);
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const classes = setupRes.data.classes;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const pupilId = Number(str(sp.pupil)) || null;
  const pupilRes = pupilId ? await guarded(locale, t.noAccess, () => getObsPupil(locale, key, pupilId)) : null;
  const pupilClass = pupilRes && "data" in pupilRes ? pupilRes.data.student.class_id : null;
  const classId = classes.find((c) => String(c.id) === str(sp.class))?.id ?? classes.find((c) => c.id === pupilClass)?.id ?? classes[0].id;
  const [res, catsRes, features] = await Promise.all([
    guarded(locale, t.noAccess, () => getObsSummary(locale, key, classId, from, to)),
    guarded(locale, t.noAccess, () => getObsCategories(locale, key)),
    getFeatures(locale, key).catch(() => null),
  ]);
  if ("denied" in res) return res.denied;
  const s = res.data;
  const manager = "data" in catsRes && catsRes.data.manager;
  const base = `/${locale}/school/observations`;
  const query = `class=${classId}&from=${s.date_from}&to=${s.date_to}`;
  const unobserved = new Set(s.unobserved);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      {str(sp.error) && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{str(sp.error)}</p>}
      {features && <FeatureSwitch t={t.features} locale={locale} feature="observations" on={features.observations} manager={features.manager} />}
      <Card>
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <form action={base} className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{t.students.class}</span>
              <select name="class" defaultValue={classId} className={`${inputClass} w-48`}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{k.from}</span>
              <input name="from" type="date" dir="ltr" defaultValue={s.date_from} className={`${inputClass} w-44`} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{k.to}</span>
              <input name="to" type="date" dir="ltr" defaultValue={s.date_to} className={`${inputClass} w-44`} />
            </label>
            <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
          </form>
          {manager && <Link href={`${base}/settings`} className="ms-auto text-sm font-semibold text-brand-700 hover:underline">{k.settings}</Link>}
        </div>
        <h2 className="mb-1 font-semibold"><bdi>{s.class.name}</bdi> · <bdi>{formatDate(s.date_from, locale)}</bdi> – <bdi>{formatDate(s.date_to, locale)}</bdi></h2>
        {s.unobserved.length > 0 && <p className="mb-3 text-xs text-warning-700">{k.unobserved.replace("{n}", String(s.unobserved.length))}</p>}
        {s.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{k.pupil}</th>
                  {s.categories.map((c) => <th key={c.id} title={c.name} className="px-2 py-2 text-center font-medium"><span aria-hidden>{c.icon}</span><span className="sr-only">{c.name}</span></th>)}
                  <th className="py-2 text-end font-medium">{k.total}</th>
                </tr>
              </thead>
              <tbody>
                {s.pupils.map((p) => (
                  <tr key={p.id} className={`border-b border-sand-100 last:border-0 ${unobserved.has(p.id) ? "bg-warning-100/40" : ""}`}>
                    <td className="py-2"><Link href={`${base}?${query}&pupil=${p.id}#pupil`} className="text-brand-700 hover:underline">{p.name}</Link></td>
                    {s.categories.map((c) => {
                      const n = p.counts[String(c.id)] ?? 0;
                      return <td key={c.id} className={`px-2 py-2 text-center tabular-nums ${n === 0 ? "text-ink-500/50" : c.polarity === "negative" ? "text-warning-700" : c.polarity === "positive" ? "text-success-700" : ""}`}>{n || "·"}</td>;
                    })}
                    <td className="py-2 text-end tabular-nums">{p.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-ink-500">{s.categories.map((c) => `${c.icon} ${c.name}`).join(" · ")}</p>
      </Card>
      {pupilRes && "data" in pupilRes && (
        <div id="pupil"><Card>
          <h2 className="mb-3 font-semibold">{pupilRes.data.student.name} · <bdi>{pupilRes.data.student.class_name}</bdi></h2>
          {pupilRes.data.observations.length === 0 ? <p className="text-sm text-ink-500">{k.noneForPupil}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {pupilRes.data.observations.map((o) => {
                const c = pupilRes.data.categories.find((x) => x.id === o.category_id);
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="w-24 text-xs text-ink-500"><bdi>{formatDate(o.date, locale)}</bdi></span>
                    <span aria-hidden>{c?.icon}</span>
                    <span className="flex-1">{c?.name}{o.subject_name && <span className="text-xs text-ink-500"> · {o.subject_name}</span>}
                      {o.note && <span className="block text-xs text-ink-500">{o.note}</span>}</span>
                    {o.inform && <Badge tone="brand">{k.informed}</Badge>}
                    <span className="text-xs text-ink-500">{o.by}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card></div>
      )}
    </div>
  );
}
