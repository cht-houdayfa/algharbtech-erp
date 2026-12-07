import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getLead, type LeadStatus } from "@/lib/crm";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "../../created-banner";
import { LostForm, ReopenButton, StageSteps, WonButton } from "./lead-actions";

type Params = Promise<{ id: string }>;
const statusTone: Record<LeadStatus, Tone> = { pending: "brand", won: "success", lost: "danger" };

export default async function OpportunityPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.crm;
  return (
    <Shell locale={locale} dict={dict} active="crm" path="/crm">
      <Link href={`/${locale}/crm`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{t.back}</Link>
      <Suspense>
        <CreatedBanner template={t.created} />
        <CreatedBanner template={t.wonBanner} param="won" />
        <CreatedBanner template={t.lostBanner} param="lost" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <LeadView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function LeadView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.crm;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let lead;
  try {
    lead = Number.isInteger(id) && id > 0 ? await getLead(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) lead = null;
    else throw e;
  }
  if (!lead) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const facts: [string, ReactNode][] = [
    [t.company, lead.company || "—"],
    [t.contact, lead.contact || "—"],
    [t.email, lead.email ? <a href={`mailto:${lead.email}`} className="text-brand-700 hover:underline" dir="ltr">{lead.email}</a> : "—"],
    [t.phone, lead.phone ? <a href={`tel:${lead.phone.replace(/\s/g, "")}`} className="text-brand-700 hover:underline" dir="ltr">{lead.phone}</a> : "—"],
    [t.revenue, money(lead.revenue)],
    [t.probability, <bdi key="p">{Math.round(lead.probability)}%</bdi>],
    [t.deadline, lead.deadline ? (
      <span className={lead.late ? "text-danger-700" : undefined}>{formatDate(lead.deadline, locale)}{lead.late ? ` · ${t.late}` : ""}</span>
    ) : "—"],
    [t.owner, lead.user || "—"],
    [t.since, formatDate(lead.created, locale)],
  ];
  const open = lead.status === "pending";
  const quoteParams = new URLSearchParams({
    opportunity: String(lead.id),
    ...(lead.company ? { customer: lead.company } : {}),
    ...(lead.ice ? { ice: lead.ice } : {}),
  });
  const quoteStates = t.quoteStates as Record<string, string>;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold">{lead.name}</h1>
              <p className="mt-2 flex flex-wrap gap-2">
                <Badge tone={statusTone[lead.status]}>{t.statuses[lead.status]}</Badge>
                {lead.status === "lost" && lead.lostReason && <Badge tone="neutral">{lead.lostReason}</Badge>}
                {lead.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              </p>
            </div>
            {lead.source === "odoo" && (
              <div className="flex flex-wrap items-start gap-2">
                {open && <WonButton t={t} locale={locale} id={lead.id} />}
                {open && <LostForm t={t} locale={locale} id={lead.id} reasons={lead.lostReasons} />}
                {!open && <ReopenButton t={t} locale={locale} id={lead.id} />}
              </div>
            )}
          </div>
          <StageSteps t={t} locale={locale} id={lead.id} current={lead.stageId}
            stages={lead.stages.filter((s) => !s.won || s.id === lead.stageId)} disabled={!open || lead.source === "demo"} />
          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-500">{k}</dt>
                <dd className="mt-1 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {lead.notes && (
            <div className="mt-6 text-sm">
              <h2 className="mb-1 text-ink-500">{t.notes}</h2>
              <p className="whitespace-pre-line">{lead.notes}</p>
            </div>
          )}
        </Card>
      </div>

      <Card className="h-fit">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="font-semibold">{t.quotations}</h2>
          {lead.status !== "lost" && (
            <Link href={`/${locale}/sales/new?${quoteParams}`}
              className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.newQuote}</Link>
          )}
        </div>
        {lead.quotations.length === 0 ? (
          <p className="text-sm text-ink-500">{t.noQuotations}</p>
        ) : (
          <ul className="flex flex-col gap-3 text-sm">
            {lead.quotations.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3">
                <Link href={`/${locale}/sales/${q.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{q.name}</bdi></Link>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{money(q.total)}</span>
                  <Badge tone={q.state === "sale" ? "success" : "neutral"}>{quoteStates[q.state] ?? q.state}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
