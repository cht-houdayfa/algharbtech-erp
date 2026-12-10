import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getSetup, listStudents } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../common";

const STATES = ["enrolled", "left", "all"] as const;

export default async function StudentsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/students">
      <SchoolTabs dict={dict} locale={locale} active="students" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{t.students.title}</h1>
        <Link href={`/${locale}/school/students/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.students.new}</Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <List dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function List({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const state = STATES.find((s) => s === sp.state) ?? "enrolled";
  const q = str(sp.q);
  const classId = /^\d+$/.test(str(sp.class)) ? Number(sp.class) : null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([listStudents(locale, key, q, classId, state), getSetup(locale, key)]));
  if ("denied" in res) return res.denied;
  const [rows, setup] = res.data;
  const base = `/${locale}/school/students`;
  const href = (s: string) => `${base}?${new URLSearchParams({ ...(s !== "enrolled" ? { state: s } : {}), ...(q ? { q } : {}), ...(classId ? { class: String(classId) } : {}) })}`;
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex w-fit gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {STATES.map((s) => (
            <Link key={s} href={href(s)} aria-current={s === state ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${s === state ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{t.students.states[s]}</Link>
          ))}
        </nav>
        <form action={base} className="flex flex-wrap gap-2">
          {state !== "enrolled" && <input type="hidden" name="state" value={state} />}
          <select name="class" defaultValue={classId ?? ""} aria-label={t.students.class} className={`${inputClass} w-44`}>
            <option value="">{t.students.allClasses}</option>
            {setup.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input name="q" defaultValue={q} placeholder={t.students.search} aria-label={t.students.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      {rows.length === 0 ? <p className="py-8 text-center text-sm text-ink-500">{t.students.none}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-xs text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 text-start font-medium">{t.students.name}</th>
                <th className="py-2 text-start font-medium">{t.students.massar}</th>
                <th className="py-2 text-start font-medium">{t.students.class}</th>
                <th className="py-2 text-start font-medium">{t.students.guardian}</th>
                <th className="py-2 text-start font-medium">{t.students.options}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-2.5">
                    <Link href={`${base}/${s.id}`} className="font-semibold text-brand-700 hover:underline">{s.name}</Link>
                    {s.name_latin && <span className="block text-xs text-ink-500" dir="ltr">{s.name_latin}</span>}
                  </td>
                  <td className="py-2.5 font-mono text-xs" dir="ltr">{s.massar_code || "—"}</td>
                  <td className="py-2.5">{s.class_name ? <bdi>{s.class_name}</bdi> : <Badge tone="warning">{t.students.noClass}</Badge>}</td>
                  <td className="py-2.5">
                    <Link href={`/${locale}/school/families/${s.guardian_id}`} className="hover:underline">{s.guardian_name}</Link>
                    {s.guardian_phone && <span className="block text-xs text-ink-500" dir="ltr">{s.guardian_phone}</span>}
                  </td>
                  <td className="py-2.5">
                    <span className="flex flex-wrap gap-1">
                      {s.state === "left" && <Badge tone="neutral">{t.students.state.left}</Badge>}
                      {s.transport && <Badge tone="brand">{t.fees.transport}</Badge>}
                      {s.canteen && <Badge tone="brand">{t.fees.canteen}</Badge>}
                      {s.scholarship > 0 && <Badge tone="success">{t.students.scholarshipBadge.replace("{n}", String(s.scholarship))}</Badge>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
