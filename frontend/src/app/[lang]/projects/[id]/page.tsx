import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { formatHours, isLate } from "@/lib/project-query";
import { getProject } from "@/lib/projects";
import { requireSession } from "@/lib/session";
import { BudgetBar } from "../budget-bar";
import { ArchiveForm, InvoiceForm, LogForm, MoveForm, TaskForm } from "./project-forms";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ProjectPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="projects" path="/projects">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  const t = dict.projects;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let p;
  try {
    p = await getProject(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 404) notFound();
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => formatMoney(n, p.currency, locale);
  const today = new Date().toISOString().slice(0, 10);
  const openTasks = p.task_list.filter((k) => !k.done).map((k) => ({ id: k.id, name: k.name }));
  const notice = sp.added === "1" ? t.notices.added : sp.logged === "1" ? t.notices.logged : "";
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/${locale}/projects`} className="text-sm text-brand-700 hover:underline">{t.back}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{p.name}</h1>
          {!p.active && <Badge tone="warning">{t.archived}</Badge>}
        </div>
        <p className="mt-1 text-sm text-ink-500">
          {p.customer ? p.customer.name : t.internal}
          {p.manager && <> · {t.manager}: {p.manager}</>}
          {p.start && <> · <bdi>{formatDate(p.start, locale)}</bdi></>}
          {p.deadline && <> – <bdi>{formatDate(p.deadline, locale)}</bdi></>}
          {p.rate > 0 && <> · {t.rateLine.replace("{rate}", money(p.rate))}</>}
        </p>
        {notice && <p className="mt-3 rounded-xl bg-success-100 px-3 py-2 text-sm font-semibold text-success-700">{notice}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <Card><p className="mb-2 text-sm text-ink-500">{t.hours}</p><BudgetBar spent={p.hours} allocated={p.allocated} label={t.hoursOf} /></Card>
        <Card><p className="text-sm text-ink-500">{t.cost}</p><p className="mt-1 text-2xl font-bold tabular-nums">{money(p.cost)}</p></Card>
        <Card><p className="text-sm text-ink-500">{t.invoiced}</p><p className="mt-1 text-2xl font-bold tabular-nums">{money(p.invoiced)}</p></Card>
        <Card>
          <p className="text-sm text-ink-500">{t.toInvoice}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{p.rate ? money(p.unbilled_amount) : "—"}</p>
          {p.rate > 0 && <p className="text-xs text-ink-500">{t.unbilledHours.replace("{hours}", `\u2066${formatHours(p.unbilled_hours)}\u2069`)}</p>}
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {p.stages.map((s) => {
          const tasks = p.task_list.filter((k) => k.stage_id === s.id);
          return (
            <section key={s.id} aria-label={s.name} className="flex flex-col gap-3 rounded-card bg-sand-100 p-3">
              <h2 className="flex items-center justify-between px-1 text-sm font-semibold">{s.name}<span className="text-ink-500">{tasks.length}</span></h2>
              {tasks.length === 0 && <p className="px-1 py-4 text-center text-xs text-ink-500">{t.noTasks}</p>}
              {tasks.map((k) => {
                const late = isLate(k.deadline, k.done, today);
                return (
                  <article key={k.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-sand-200">
                    <p className="font-medium">{k.priority && <span className="me-1 text-accent-500" aria-label={t.priority}>★</span>}{k.name}</p>
                    <p className="mt-1 text-xs text-ink-500">
                      {k.users.map((u) => u.name).join(", ") || t.unassigned}
                      {k.deadline && <> · <span className={late ? "font-semibold text-danger-700" : ""}>{late ? t.late : t.due} <bdi>{formatDate(k.deadline, locale)}</bdi></span></>}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-ink-500"><bdi dir="ltr">{formatHours(k.spent)}{k.allocated ? ` / ${formatHours(k.allocated)}` : ""}</bdi></p>
                    <MoveForm t={t} locale={locale} project={p.id} task={k.id} current={s.id} stages={p.stages} />
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-3 font-semibold">{t.timesheets}</h2>
          {p.timesheets.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">{t.noTime}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.date}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.employee}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.task}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.hoursCol}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.cost}</th>
                    <th className="py-2 text-start font-medium">{t.invoice}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.timesheets.map((l) => (
                    <tr key={l.id} className="border-b border-sand-100 last:border-0">
                      <td className="whitespace-nowrap py-2.5 pe-4">{formatDate(l.date, locale)}</td>
                      <td className="py-2.5 pe-4">{l.employee}</td>
                      <td className="py-2.5 pe-4">{l.task ? l.task.name : "—"}{l.description && <span className="block text-xs text-ink-500">{l.description}</span>}</td>
                      <td className="py-2.5 pe-4 text-end tabular-nums"><bdi dir="ltr">{formatHours(l.hours)}</bdi></td>
                      <td className="py-2.5 pe-4 text-end tabular-nums">{money(l.cost)}</td>
                      <td className="py-2.5">{l.invoice ? <Link href={`/${locale}/invoices/${l.invoice.id}`} className="text-brand-700 hover:underline"><bdi>{l.invoice.name || t.draft}</bdi></Link> : <span className="text-ink-500">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-6">
          <LogForm t={t} locale={locale} project={p.id} tasks={openTasks} employees={p.employees} me={p.my_employee} today={today} />
          <TaskForm t={t} locale={locale} project={p.id} users={p.users} />
          {p.can_invoice && p.unbilled_hours > 0 && <InvoiceForm t={t} locale={locale} project={p.id} />}
          {p.can_manage && <ArchiveForm t={t} locale={locale} project={p.id} active={p.active} />}
        </div>
      </div>
    </div>
  );
}
