import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getPipeline, weighted } from "@/lib/crm";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function CrmPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="crm" path="/crm">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{dict.crm.title}</h1>
        <Link href={`/${locale}/crm/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.crm.newOpportunity}
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Board dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Board({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.crm;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const mine = sp.mine === "1";
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getPipeline(locale, session?.key ?? null, q, mine);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/crm`;
  const href = (m: boolean) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(m ? { mine: "1" } : {}) })}`;
  const total = data.stages.reduce((s, c) => s + c.count, 0);
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t.title} className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {[false, true].map((m) => (
            <Link key={String(m)} href={href(m)} aria-current={m === mine ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${m === mine ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
              {m ? t.mine : t.all}
            </Link>
          ))}
        </nav>
        <form action={base} className="flex gap-2">
          {mine && <input type="hidden" name="mine" value="1" />}
          <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      <p className="mb-4 flex flex-wrap items-center gap-4 text-sm text-ink-500">
        <span>{t.count.replace("{count}", String(total))}</span>
        <span>{t.weighted}: <strong className="text-ink-900">{money(weighted(data.stages))}</strong></span>
        {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
      </p>
      <div className="flex gap-4 overflow-x-auto pb-4">
        {data.stages.map((stage) => (
          <section key={stage.id} aria-label={stage.name} className="flex w-64 shrink-0 flex-col gap-3 rounded-card bg-sand-100 p-3">
            <header className="px-1">
              <h2 className="flex items-center justify-between font-semibold">
                <span>{stage.name}</span>
                <span className="rounded-full bg-white px-2 text-xs text-ink-500">{stage.count}</span>
              </h2>
              <p className={`mt-1 text-sm tabular-nums ${stage.won ? "text-success-700" : "text-ink-500"}`}>{money(stage.revenue)}</p>
            </header>
            {stage.cards.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-ink-500">{t.empty}</p>
            ) : stage.cards.map((c) => (
              <Link key={c.id} href={`${base}/${c.id}`}
                className="block rounded-xl bg-white p-3 text-sm shadow-sm ring-1 ring-sand-200 hover:ring-brand-500">
                <p className="font-semibold">{c.name}</p>
                {c.company && <p className="mt-1 text-ink-500">{c.company}</p>}
                <p className="mt-2 flex items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">{money(c.revenue)}</span>
                  {c.deadline && (
                    <span className={`text-xs ${c.late ? "font-semibold text-danger-700" : "text-ink-500"}`}>
                      {c.late ? `${t.late} · ` : ""}{formatDate(c.deadline, locale)}
                    </span>
                  )}
                </p>
                {!stage.won && (
                  <div className="mt-2 h-1.5 rounded-full bg-sand-100" aria-label={`${t.probability} ${Math.round(c.probability)}%`}>
                    <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.max(0, c.probability))}%` }} />
                  </div>
                )}
              </Link>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
