import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getExams } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ExamsPanel } from "./panel";

export default async function ExamsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/exams">
      <SchoolTabs dict={dict} locale={locale} active="exams" />
      <h1 className="text-2xl font-bold">{t.exams.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.exams.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.from)) ? str(sp.from) : "";
  const classId = Number(str(sp.class)) || 0;
  const res = await guarded(locale, t.noAccess, () => getExams(locale, key, from, undefined, classId || undefined));
  if ("denied" in res) return res.denied;
  const cal = res.data;
  const classes = [...new Map(cal.choices.map((c) => [c.class_id, c.class_name])).entries()];
  const base = `/${locale}/school/exams`;
  const query: Record<string, string> = { ...(classId ? { class: String(classId) } : {}), ...(from ? { from } : {}) };
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <form action={base} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-ink-500">{t.students.class}</span>
          <select key={classId} name="class" defaultValue={classId || ""} className={`${inputClass} w-56`}>
            <option value="">{t.exams.allClasses}</option>
            {classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {from && <input type="hidden" name="from" value={from} />}
        <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
      </form>
      <ExamsPanel dict={dict} locale={locale} cal={cal} base={base} query={query} editId={Number(str(sp.edit)) || null} />
    </div>
  );
}
