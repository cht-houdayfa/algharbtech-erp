import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { bankJournals, bankOverview, pickJournal } from "@/lib/bank";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner, ImportForm, OpenLine, UndoButton } from "./bank-forms";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function BankPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/bank">
      <AccountingTabs dict={dict} locale={locale} active="bank" />
      <h1 className="text-2xl font-bold">{dict.bank.title}</h1>
      <p className="mb-6 mt-1 text-sm text-ink-500">{dict.bank.intro}</p>
      <Suspense><DoneBanner t={dict.bank} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <BankView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function BankView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.bank;
  const sp = await searchParams;
  const session = odooConfigured() ? await requireSession(locale) : null;
  const key = session?.key ?? null;
  let journals, journal, data;
  try {
    journals = await bankJournals(locale, key);
    journal = pickJournal(journals, sp.journal);
    data = journal ? await bankOverview(locale, key, journal.id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  if (!journal || !data) return <Card><p className="text-sm text-ink-500">{dict.dashboard.noAccess}</p></Card>;
  const common = { t, locale, journal: journal.id };

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-4 xl:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 font-semibold">
            {t.toReconcile.replace("{count}", String(data.open_count))}
            {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
          </h2>
          {journals.length > 1 && (
            <nav aria-label={t.journal} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
              {journals.map((j) => (
                <Link key={j.id} href={`/${locale}/bank?journal=${j.id}`} aria-current={j.id === journal.id ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 ${j.id === journal.id ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                  {j.name}
                </Link>
              ))}
            </nav>
          )}
        </div>
        {data.open.length === 0 ? (
          <Card><p className="py-6 text-center text-sm text-ink-500">{t.nothingLeft}</p></Card>
        ) : (
          data.open.map((line) => <OpenLine key={`${line.id}-${line.residual}`} {...common} line={line} />)
        )}
      </div>

      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-1 font-semibold">{t.importTitle}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.journal} : {journal.name}</p>
          <ImportForm {...common} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t.reconciled}</h2>
          {data.done.length === 0 ? (
            <p className="text-sm text-ink-500">{t.noneReconciled}</p>
          ) : (
            <ul className="flex flex-col gap-3 text-sm">
              {data.done.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-3 border-b border-sand-100 pb-3 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate font-medium"><bdi>{l.label}</bdi></p>
                    <p className="text-ink-500">
                      {formatDate(l.date, locale)} · <span className="tabular-nums"><bdi>{formatMAD(l.amount, locale)}</bdi></span>
                    </p>
                    <p className="text-ink-500">
                      {l.matched.length > 0 && <bdi>{l.matched.join(", ")}</bdi>}
                      {l.matched.length === 0 && l.other.length > 0 && t.bookedAs.replace("{accounts}", l.other.join(", "))}
                    </p>
                  </div>
                  <UndoButton {...common} line={l.id} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
