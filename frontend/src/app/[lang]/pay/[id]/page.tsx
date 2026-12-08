import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import { Badge } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { lookupInvoice } from "@/lib/saas";
import { CardButton } from "./card-button";
import { Refresh } from "./refresh";

type Query = Promise<Record<string, string | string[] | undefined>>;

export default async function PayPage({ params, searchParams }: PageProps<"/[lang]/pay/[id]">) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <PublicShell dict={dict} locale={locale} path="/pricing">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-white/10" />}>
        <Invoice dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </PublicShell>
  );
}

async function Invoice({ dict, locale, params, searchParams }: {
  dict: Dictionary; locale: Locale; params: Promise<{ id: string }>; searchParams: Query;
}) {
  const t = dict.saas.pay;
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = typeof query.token === "string" ? query.token : "";
  const result = query.result === "ok" || query.result === "fail" ? query.result : null;
  const invoice = /^\d+$/.test(id) && token ? await lookupInvoice(Number(id), token, locale) : null;
  if (!invoice) {
    return <section className="rounded-card bg-white p-8 text-ink-700 shadow-xl">{t.notFound}</section>;
  }
  const money = (n: number) => formatMAD(n, locale);
  const rows: [string, string][] = [
    [t.date, invoice.date ? formatDate(invoice.date, locale) : "—"],
    [t.due, invoice.due ? formatDate(invoice.due, locale) : "—"],
    [t.untaxed, money(invoice.untaxed)],
    [t.total, money(invoice.total)],
  ];
  // Amounts and dates follow the page direction; <bdi> keeps each one whole inside it.
  const waiting = result === "ok" && !invoice.paid;
  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-card bg-white p-8 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold"><bdi>{t.title.replace("{number}", invoice.number)}</bdi></h1>
            <p className="mt-1 text-sm text-ink-500">{t.subtitle.replace("{customer}", invoice.customer)}</p>
          </div>
          <Badge tone={invoice.paid ? "success" : "warning"}>{invoice.paid ? t.paid : t.unpaid}</Badge>
        </div>
        {result && !invoice.paid && (
          <p role="status" className={`mt-5 rounded-xl px-3 py-2 text-sm ${waiting ? "bg-brand-50 text-brand-700" : "bg-danger-100 text-danger-700"}`}>
            {waiting ? t.resultOk : t.resultFail}
          </p>
        )}
        {waiting && <Refresh seconds={4} />}
        <ul className="mt-5 text-sm text-ink-700">
          {invoice.lines.map((line) => <li key={line} className="border-b border-sand-100 py-2">{line}</li>)}
        </ul>
        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-ink-500">{label}</dt>
              <dd className="text-end font-medium"><bdi>{value}</bdi></dd>
            </div>
          ))}
          <dt className="pt-2 font-semibold">{t.residual}</dt>
          <dd className="pt-2 text-end text-xl font-bold"><bdi>{money(invoice.residual)}</bdi></dd>
        </dl>
        {invoice.paid && <p className="mt-5 rounded-xl bg-success-100 px-3 py-2 text-sm text-success-700">{t.paidNote}</p>}
      </section>

      {!invoice.paid && (
        <div className="grid gap-5 md:grid-cols-2">
          {invoice.card && (
            <section className="flex flex-col gap-3 rounded-card bg-white p-6 shadow-xl">
              <h2 className="text-lg font-bold">{t.cardTitle}</h2>
              <p className="text-sm text-ink-500">{t.cardHelp}</p>
              <div className="mt-auto">
                <CardButton t={t} id={invoice.id} token={token} lang={locale}
                  label={t.cardButton.replace("{amount}", money(invoice.residual))} />
              </div>
            </section>
          )}
          <section className={`flex flex-col gap-3 rounded-card bg-white p-6 shadow-xl ${invoice.card ? "" : "md:col-span-2"}`}>
            <h2 className="text-lg font-bold">{t.transferTitle}</h2>
            <p className="text-sm text-ink-500">{t.transferHelp}</p>
            {invoice.bank ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-ink-500">{t.holder}</dt><dd>{invoice.bank.holder}</dd>
                {invoice.bank.name && <><dt className="text-ink-500">{t.bank}</dt><dd>{invoice.bank.name}</dd></>}
                <dt className="text-ink-500">{t.account}</dt><dd><bdi className="font-mono">{invoice.bank.account}</bdi></dd>
                <dt className="text-ink-500">{t.reference}</dt><dd><bdi className="font-mono">{invoice.reference}</bdi></dd>
              </dl>
            ) : (
              <p className="text-sm text-ink-700">{t.noBank}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
