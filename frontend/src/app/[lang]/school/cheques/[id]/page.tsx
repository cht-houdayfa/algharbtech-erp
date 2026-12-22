import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolCheque } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { ChequeBadge } from "../common";
import { BounceForm, ChequeButton, SettleForm } from "../forms";

type Params = Promise<{ id: string }>;

export default async function ChequePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.cheques;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const id = Number((await params).id);
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolCheque(locale, key, id));
  if ("denied" in res) return res.denied;
  const c = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, c.currency, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const rows: [string, React.ReactNode][] = [
    [k.family, <Link key="f" href={`/${locale}/school/families/${c.guardian_id}`} className="text-brand-700 hover:underline">{c.guardian}</Link>],
    [k.bank, c.bank], [k.number, <bdi key="n" dir="ltr">{c.number}</bdi>], [k.amount, money(c.amount)],
    [k.dueDate, <bdi key="d">{formatDate(c.due_date, locale)}</bdi>],
    ...(c.drawer ? [[k.drawer, c.drawer] as [string, React.ReactNode]] : []),
    ...(c.received_on ? [[k.receivedOn, <bdi key="r">{formatDate(c.received_on, locale)}</bdi>] as [string, React.ReactNode]] : []),
    ...(c.recorded_by ? [[k.recordedBy, c.recorded_by] as [string, React.ReactNode]] : []),
    ...(c.note ? [[k.note, c.note] as [string, React.ReactNode]] : []),
    ...((c.split ?? []).length ? [[k.splitFor, <span key="s" className="flex flex-col">{c.split!.map((x, i) => <span key={i}>{x.student ? `${x.student} · ` : ""}{x.label} {money(x.amount)}</span>)}</span>] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href={`/${locale}/school/cheques?status=${c.state === "deposited" || c.state === "bounced" ? c.state : "portfolio"}`} className="text-sm text-ink-500 hover:underline">← {k.title}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{c.bank} · <bdi dir="ltr">{c.number}</bdi></h1>
        <ChequeBadge dict={dict} cheque={c} />
      </div>
      <DoneNote t={t} done={sp.done} />
      <Card>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-ink-500">{label}</dt><dd className="font-medium">{value}</dd></div>)}
        </dl>
      </Card>
      {c.deposit && (
        <Card>
          <h2 className="mb-2 font-semibold">{k.depositedTitle}</h2>
          <p className="text-sm"><Link href={`/${locale}/school/cheques/deposits/${c.deposit.id}`} className="font-semibold text-brand-700 hover:underline"><bdi>{c.deposit.name}</bdi></Link>
            {" · "}<bdi>{formatDate(c.deposit.date, locale)}</bdi></p>
          {c.payments.length > 0 && (
            <ul className="mt-2 divide-y divide-sand-100 text-sm">
              {c.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span><bdi>{p.name}</bdi>{p.invoices.length > 0 && <span className="text-ink-500"> · {p.invoices.map((i) => <bdi key={i} className="me-1">{i}</bdi>)}</span>}
                    {p.invoices.length === 0 && p.state !== "canceled" && <span className="text-ink-500"> · {k.advance}</span>}</span>
                  <span className={`tabular-nums ${p.state === "canceled" ? "text-ink-500 line-through" : ""}`}>{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {c.state === "bounced" && (
        <Card className={c.open_bounce ? "ring-danger-200" : ""}>
          <h2 className="mb-1 font-semibold text-danger-700">{k.bouncedTitle}</h2>
          <p className="text-sm">{k.bouncedOn}: <bdi>{c.bounced_on ? formatDate(c.bounced_on, locale) : "—"}</bdi>{c.bounce_reason && <> · {c.bounce_reason}</>}</p>
          {c.fee_invoice && <p className="mt-1 text-sm">{k.feeBilled} <Link href={`/${locale}/invoices/${c.fee_invoice.id}`} className="text-brand-700 hover:underline"><bdi>{c.fee_invoice.name}</bdi></Link> · {money(c.fee_invoice.total)}</p>}
          {c.replaced_by.length > 0 && (
            <p className="mt-2 text-sm">{k.replacedBy} {c.replaced_by.map((r) => (
              <Link key={r.id} href={`/${locale}/school/cheques/${r.id}`} className="me-2 font-semibold text-brand-700 hover:underline">{r.bank} <bdi dir="ltr">{r.number}</bdi></Link>))}</p>
          )}
          {c.settled_on && <p className="mt-2 text-sm text-success-700">{k.settledOn.replace("{date}", formatDate(c.settled_on, locale))} · {c.settled_note}</p>}
          {c.open_bounce && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-sm text-ink-500">{k.replaceIntro}</p>
                <Link href={`/${locale}/school/cheques/new?replaces=${c.id}`} className="inline-block rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">{k.replace}</Link>
              </div>
              <SettleForm t={t} locale={locale} cheque={c.id} />
            </div>
          )}
        </Card>
      )}
      {c.replaces && (
        <p className="text-sm text-ink-500">{k.replaces} <Link href={`/${locale}/school/cheques/${c.replaces.id}`} className="font-semibold text-brand-700 hover:underline">{c.replaces.bank} <bdi dir="ltr">{c.replaces.number}</bdi></Link></p>
      )}
      {c.state === "deposited" && (
        <Card>
          <h2 className="mb-1 font-semibold">{k.bounceTitle}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.bounceHelp}</p>
          <BounceForm t={t} locale={locale} cheque={c.id} today={today} fee={c.bounce_fee} />
        </Card>
      )}
      {c.state === "portfolio" && (
        <Card>
          <p className="mb-3 text-sm text-ink-500">{c.due_date > today ? k.waitHelp.replace("{date}", formatDate(c.due_date, locale)) : k.readyHelp}</p>
          <div className="flex flex-wrap gap-3">
            {c.due_date <= today && <Link href={`/${locale}/school/cheques`} className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">{k.toDeposit}</Link>}
            <ChequeButton t={t} locale={locale} cheque={c.id} act="give_back" label={k.giveBack} confirm={k.giveBackConfirm} />
            <ChequeButton t={t} locale={locale} cheque={c.id} act="cancel" label={k.cancel} confirm={k.cancelConfirm} />
          </div>
        </Card>
      )}
    </div>
  );
}
