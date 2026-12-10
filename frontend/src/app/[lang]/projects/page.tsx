import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { budgetUse, formatHours } from "@/lib/project-query";
import { listProjects } from "@/lib/projects";
import { requireSession } from "@/lib/session";
import { BudgetBar } from "./budget-bar";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ProjectsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.projects;
  return (
    <Shell locale={locale} dict={dict} active="projects" path="/projects">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <Link href={`/${locale}/projects/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.newProject}</Link>
      </div>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <List dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function List({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.projects;
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const status = sp.status === "archived" ? "archived" : "open";
  const q = typeof sp.q === "string" ? sp.q : "";
  const session = await requireSession(locale);
  let data;
  try {
    data = await listProjects(locale, session.key, q, status);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/projects`;
  const toInvoice = data.rows.reduce((s, r) => s + r.unbilled_amount, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t.title} className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {(["open", "archived"] as const).map((s) => (
            <Link key={s} href={s === "open" ? base : `${base}?status=archived`} aria-current={s === status ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${s === status ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{t.statuses[s]}</Link>
          ))}
        </nav>
        {toInvoice > 0 && <p className="text-sm text-ink-500">{t.totalToInvoice} <span className="font-semibold text-ink-900">{formatMoney(toInvoice, data.currency, locale)}</span></p>}
        <form action={base} className="flex gap-2">
          {status === "archived" && <input type="hidden" name="status" value="archived" />}
          <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      {data.rows.length === 0 ? (
        <Card><p className="py-8 text-center text-sm text-ink-500">{status === "open" && !q ? t.none : t.empty}</p></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.rows.map((p) => {
            const use = budgetUse(p.hours, p.allocated);
            return (
              <Link key={p.id} href={`${base}/${p.id}`} className="block rounded-card bg-white p-5 shadow-sm ring-1 ring-sand-200 hover:ring-brand-500">
                <div className="mb-1 flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-ink-900">{p.name}</h2>
                  {use.over && <Badge tone="danger">{t.overBudget}</Badge>}
                </div>
                <p className="mb-4 text-sm text-ink-500">{p.customer ? p.customer.name : t.internal}{p.deadline && <> · {t.due} <bdi>{formatDate(p.deadline, locale)}</bdi></>}</p>
                <BudgetBar spent={p.hours} allocated={p.allocated} label={t.hoursOf} />
                <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="text-ink-500">{t.openTasks}</dt><dd className="text-sm font-semibold">{p.open_tasks} / {p.tasks}</dd></div>
                  <div><dt className="text-ink-500">{t.cost}</dt><dd className="text-sm font-semibold tabular-nums">{formatMoney(p.cost, p.currency, locale)}</dd></div>
                  <div><dt className="text-ink-500">{t.toInvoice}</dt><dd className="text-sm font-semibold tabular-nums">{p.rate ? formatMoney(p.unbilled_amount, p.currency, locale) : "—"}</dd></div>
                </dl>
                {p.unbilled_hours > 0 && p.rate > 0 && <p className="mt-2 text-xs text-ink-500">{t.unbilledHours.replace("{hours}", `\u2066${formatHours(p.unbilled_hours)}\u2069`)}</p>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
