import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { IMPORT_KINDS, isImportKind, type ImportKind } from "@/lib/import-template";
import { ImportFlow } from "./import-flow";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ImportPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.import;
  return (
    <Shell locale={locale} dict={dict} active="import" path="/import">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ImportView searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function ImportView({ searchParams }: { searchParams: Search }) {
  const [dict, locale, sp] = await Promise.all([getDictionary(), getLocale(), searchParams]);
  const t = dict.import;
  const kind: ImportKind = isImportKind(sp.kind) ? sp.kind : "contacts";
  const help = t.columnHelp[kind] as Record<string, string>;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label={t.title} className="flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
        {IMPORT_KINDS.map((k) => (
          <Link key={k} href={`/${locale}/import?kind=${k}`} aria-current={k === kind ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 ${k === kind ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
            {t.tabs[k]}
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <h2 className="mb-1 font-semibold">{t.step1}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.templateHelp}</p>
          <a href={`/${locale}/import/template/${kind}`} download
            className="mb-5 inline-flex rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
            {t.download}
          </a>
          <h3 className="mb-2 text-sm font-semibold">{t.columnsTitle}</h3>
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
          <ImportFlow key={kind} t={t} locale={locale} kind={kind} />
        </div>
      </div>
    </div>
  );
}
