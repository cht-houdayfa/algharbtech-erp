import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getExams } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../school/common";
import { ExamsPanel } from "../../school/exams/panel";

export default async function TeacherExamsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="exams" path="/exams">
      <h1 className="text-2xl font-bold">{dict.school.exams.title}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.teacher.examsIntro}</p>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.from)) ? str(sp.from) : "";
  const res = await guarded(locale, dict.teacher.noAccess, () => getExams(locale, key, from), "teacher");
  if ("denied" in res) return res.denied;
  return (
    <>
      <DoneNote t={dict.school} done={sp.done} />
      <ExamsPanel dict={dict} locale={locale} cal={res.data} base={`/${locale}/teacher/exams`} query={from ? { from } : {}} editId={Number(str(sp.edit)) || null} />
    </>
  );
}
