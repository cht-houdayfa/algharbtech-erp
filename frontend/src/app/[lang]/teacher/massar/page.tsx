import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getExams } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../../school/common";
import { MassarCard } from "../../school/massar/card";

export default async function TeacherMassarPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="massar" path="/massar">
      <h1 className="text-2xl font-bold">{dict.school.massar.title}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.school.massar.intro}</p>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.noAccess, () => getExams(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  return <MassarCard dict={dict} locale={locale} choices={res.data.choices} />;
}
