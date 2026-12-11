import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TeacherShell } from "@/components/teacher-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getDiary } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../../school/common";
import { DiaryPanel } from "../../../school/diary/panel";

type Params = Promise<{ id: string }>;

export default async function TeacherClassDiaryPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="diary" path="/diary">
      <Link href={`/${locale}/teacher/diary`} className="text-sm text-brand-700 hover:underline">{dict.teacher.back}</Link>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).id;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const classId = Number(raw);
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const sp = await searchParams;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.week)) ? str(sp.week) : "";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.notYours, () => getDiary(locale, key, classId, week), "teacher");
  if ("denied" in res) return <div className="mt-4">{res.denied}</div>;
  const d = res.data;
  return (
    <div className="mt-3 flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{dict.school.diary.title} · <bdi>{d.class.name}</bdi></h1>
      <DoneNote t={dict.school} done={sp.done} />
      <DiaryPanel dict={dict} locale={locale} diary={d} base={`/${locale}/teacher/diary/${classId}`} editId={Number(str(sp.edit)) || null} />
    </div>
  );
}
