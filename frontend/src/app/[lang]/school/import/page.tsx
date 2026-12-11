import Link from "next/link";
import { Suspense } from "react";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { isSchoolImportKind, SCHOOL_IMPORT_KINDS, type SchoolImportKind } from "@/lib/import-template";
import { ImportFlow } from "../../import/import-flow";
import type { Search } from "../common";

/** The school's lists from Excel or CSV: pupils and families, teachers, subjects, the timetable. */
export default async function SchoolImportPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.import;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/import">
      <SchoolTabs dict={dict} locale={locale} active="import" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-1 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <p className="mb-6 max-w-3xl text-sm text-ink-500">{k.order}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ searchParams }: { searchParams: Search }) {
  const [dict, locale, sp] = await Promise.all([getDictionary(), getLocale(), searchParams]);
  const t = dict.import;
  const k = dict.school.import;
  const kind: SchoolImportKind = isSchoolImportKind(sp.kind) ? sp.kind : "students";
  const help = t.columnHelp[kind] as Record<string, string>;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label={k.title} className="flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
        {SCHOOL_IMPORT_KINDS.map((x) => (
          <Link key={x} href={`/${locale}/school/import?kind=${x}`} aria-current={x === kind ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 ${x === kind ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
            {k.tabs[x]}
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <h2 className="mb-1 font-semibold">{t.step1}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.templateHelp}</p>
          <p className="mb-4 text-sm text-ink-500">{k.template.intro}</p>
          <div className="mb-4 flex flex-wrap gap-2">
            <a href={`/${locale}/school/import/template/${kind}`} download
              className="inline-flex rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">
              {k.template.excel}
            </a>
            <a href={`/${locale}/import/template/${kind}`} download
              className="inline-flex rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
              {k.template.csv}
            </a>
          </div>
          <p className="mb-2 text-xs font-semibold uppercase text-ink-500">{t.columnsTitle}</p>
          <dl className="flex flex-col gap-2 text-sm">
            {Object.entries(t.columns[kind]).map(([field, label]) => (
              <div key={field}>
                <dt className="font-medium">{label}</dt>
                {help[field] && <dd className="text-ink-500">{help[field]}</dd>}
              </div>
            ))}
          </dl>
        </Card>
        <div className="xl:col-span-2">
          <ImportFlow key={kind} t={t} locale={locale} kind={kind}
            school={{ noRights: k.noRights, year: k.year, notes: k.notes }} />
        </div>
      </div>
    </div>
  );
}
