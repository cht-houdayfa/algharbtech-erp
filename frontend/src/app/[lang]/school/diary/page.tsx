import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getDiary, getSetup } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { DiaryPanel } from "./panel";

export default async function DiaryPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/diary">
      <SchoolTabs dict={dict} locale={locale} active="diary" />
      <h1 className="text-2xl font-bold">{t.diary.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.diary.intro}</p>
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
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const classes = setupRes.data.classes;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const classId = classes.find((c) => String(c.id) === str(sp.class))?.id ?? classes[0].id;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.week)) ? str(sp.week) : "";
  const res = await guarded(locale, t.noAccess, () => getDiary(locale, key, classId, week));
  if ("denied" in res) return res.denied;
  const base = `/${locale}/school/diary`;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <form action={base} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-ink-500">{t.students.class}</span>
          <select key={classId} name="class" defaultValue={classId} className={`${inputClass} w-56`}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
          </select>
        </label>
        {week && <input type="hidden" name="week" value={week} />}
        <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
      </form>
      <DiaryPanel dict={dict} locale={locale} diary={res.data} base={base} query={{ class: String(classId) }} editId={Number(str(sp.edit)) || null} />
    </div>
  );
}
