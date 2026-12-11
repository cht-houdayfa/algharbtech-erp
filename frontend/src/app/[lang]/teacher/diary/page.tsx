import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTeacherHome } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../../school/common";

export default async function TeacherDiaryPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="diary" path="/diary">
      <h1 className="text-2xl font-bold">{dict.school.diary.title}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.teacher.diaryIntro}</p>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.teacher;
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTeacherHome(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  const h = res.data;
  if (h.classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.noClasses}</p></Card>;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {h.classes.map((c) => (
        <Link key={c.id} href={`/${locale}/teacher/diary/${c.id}`} className="rounded-card bg-white p-5 shadow-sm ring-1 ring-sand-200 hover:ring-brand-500">
          <p className="text-lg font-bold"><bdi>{c.name}</bdi></p>
          <p className="text-xs text-ink-500">{c.level_name} · {c.subjects.map((s) => s.name).join(" · ")}</p>
          <p className="mt-3 text-sm font-semibold text-brand-700">{t.openDiary}</p>
        </Link>
      ))}
    </div>
  );
}
