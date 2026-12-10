import { connection } from "next/server";
import { Suspense } from "react";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getFamily, getSetup } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../common";
import { StudentForm } from "../student-form";

export default async function NewStudentPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/students/new">
      <SchoolTabs dict={dict} locale={locale} active="students" />
      <h1 className="mb-6 text-2xl font-bold">{dict.school.students.new}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Form dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Form({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const familyId = /^\d+$/.test(str(sp.family)) ? Number(sp.family) : null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getSetup(locale, key), familyId ? getFamily(locale, key, familyId) : null]));
  if ("denied" in res) return res.denied;
  const [setup, family] = res.data;
  const hit = family ? { id: family.id, name: family.name, phone: family.phone, children: family.children.map((c) => c.name).join(", ") } : null;
  return <StudentForm t={t} locale={locale} classes={setup.classes} family={hit} />;
}
