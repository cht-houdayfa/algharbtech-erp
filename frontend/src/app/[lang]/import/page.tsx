import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { isGroceryEdition } from "@/lib/edition";
import { IMPORT_TABS, isImportTab, type ImportTab, type TemplateKind } from "@/lib/import-template";
import { ImportFlow } from "./import-flow";
import { OpeningFlow } from "./opening-flow";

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
  const kind: ImportTab = isImportTab(sp.kind) ? sp.kind : "contacts";
  const files: TemplateKind[] = kind === "opening" ? ["balances", "items"] : [kind];
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label={t.title} className="flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
        {(isGroceryEdition() ? IMPORT_TABS.filter((k) => k === "products" || k === "contacts") : IMPORT_TABS).map((k) => (
          <Link key={k} href={`/${locale}/import?kind=${k}`} aria-current={k === kind ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 ${k === kind ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
            {t.tabs[k]}
          </Link>
        ))}
      </nav>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <h2 className="mb-1 font-semibold">{t.step1}</h2>
          <p className="mb-4 text-sm text-ink-500">{kind === "opening" ? t.opening.intro : t.templateHelp}</p>
          {files.map((file) => {
            const help = t.columnHelp[file] as Record<string, string>;
            return (
              <div key={file} className="mb-5">
                {kind === "opening" && (
                  <h3 className="mb-2 text-sm font-semibold">{file === "balances" ? t.opening.balancesTemplate : t.opening.itemsTemplate}</h3>
                )}
                <a href={`/${locale}/import/template/${file}`} download
                  className="mb-4 inline-flex rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
                  {t.download}
                </a>
                <p className="mb-2 text-xs font-semibold uppercase text-ink-500">{t.columnsTitle}</p>
                <dl className="flex flex-col gap-2 text-sm">
                  {Object.entries(t.columns[file]).map(([field, label]) => (
                    <div key={field}>
                      <dt className="font-medium">{label}</dt>
                      {help[field] && <dd className="text-ink-500">{help[field]}</dd>}
                    </div>
                  ))}
                </dl>
              </div>
            );
          })}
        </Card>
        <div className="xl:col-span-2">
          {kind === "opening"
            ? <OpeningFlow t={t} locale={locale} />
            : <ImportFlow key={kind} t={t} locale={locale} kind={kind} />}
        </div>
      </div>
    </div>
  );
}
