import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolCash, getSchoolCashClosings } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { CancelButton, CountForm, MoveForm, ReopenForm, StartForm } from "./forms";

export default async function CashPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.cash;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cash">
      <SchoolTabs dict={dict} locale={locale} active="cash" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.cash;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getSchoolCash(locale, key, asked), getSchoolCashClosings(locale, key)]));
  if ("denied" in res) return res.denied;
  const [d, history] = res.data;
  // A minus sign stays in front of the figure in Arabic too.
  const money = (n: number) => n < 0 ? <bdi dir="ltr">−{formatMoney(-n, d.currency, locale)}</bdi> : <bdi>{formatMoney(n, d.currency, locale)}</bdi>;
  const day = (date: string) => <bdi>{formatDate(date, locale)}</bdi>;
  const print = (closing: number) => (
    <a href={`/${locale}/school/cash/${closing}/pdf?doc=${locale}`} className="font-semibold text-brand-700 hover:underline">{k.print}</a>
  );
  const c = d.closing;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <form className="flex flex-wrap items-center gap-2 text-sm">
        <input type="date" name="date" defaultValue={d.date} max={d.today} dir="ltr" aria-label={k.day} className={`${inputClass} w-auto`} />
        <button className="rounded-xl px-3 py-2 font-semibold ring-1 ring-sand-200 hover:ring-brand-300">{k.show}</button>
        {d.date !== d.today && <Link href={`/${locale}/school/cash`} className="text-brand-700 hover:underline">{k.today}</Link>}
        <span className="text-ink-500">{d.register}</span>
      </form>
      {d.pending && (
        <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          {k.pending} <Link href={`/${locale}/school/cash?date=${d.pending}`} className="font-semibold underline">{day(d.pending)}</Link>
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([[k.opening, d.opening, ""], [k.cashIn, d.cash_in, "text-success-700"], [k.cashOut, d.cash_out, "text-danger-700"], [k.expected, d.expected, ""]] as const).map(([label, amount, tone]) => (
          <div key={label} className="rounded-card bg-white p-4 shadow-sm ring-1 ring-sand-200">
            <p className="text-xs text-ink-500">{label}</p>
            <p className={`mt-1 text-xl font-bold tabular-nums ${tone}`}>{money(amount)}</p>
          </div>
        ))}
      </div>
      <Card>
        <h2 className="mb-2 font-semibold">{k.movements}</h2>
        {d.movements.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
          <ul className="divide-y divide-sand-100">
            {d.movements.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{m.label}</span>
                  <span className="block text-xs text-ink-500">{[k.kinds[m.kind], m.detail, m.by].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className={`font-semibold tabular-nums ${m.out ? "text-danger-700" : "text-success-700"}`}><bdi dir="ltr">{m.out ? "−" : "+"}{formatMoney(m.in || m.out, d.currency, locale)}</bdi></span>
                  {m.can_cancel && <CancelButton t={t} locale={locale} date={d.date} move={m.id} />}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 border-t border-sand-100 pt-3 text-xs text-ink-500">
          {k.cheques.replace("{n}", String(d.other.cheque.count))} {money(d.other.cheque.total)} · {k.transfers.replace("{n}", String(d.other.transfer.count))} {money(d.other.transfer.total)}
        </p>
      </Card>
      {c ? (
        <Card>
          <h2 className="mb-2 font-semibold">{k.closedTitle}</h2>
          <p className="text-sm">{k.closedBy.replace("{name}", c.by)} · {k.counted}: {money(c.counted)} · {k.difference}: {money(c.difference)}</p>
          {c.reason && <p className="mt-1 text-sm text-ink-500">{c.reason}</p>}
          <p className="my-3 text-sm">{print(c.id)}</p>
          {d.can_reopen && <ReopenForm t={t} locale={locale} date={d.date} closing={c.id} />}
        </Card>
      ) : d.locked ? (
        <Card><p className="text-sm text-ink-500">{k.locked} {d.closed_to && day(d.closed_to)}</p></Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <h2 className="mb-3 font-semibold">{k.moveTitle}</h2>
            <MoveForm key={`${d.date}-${d.movements.length}`} t={t} locale={locale} date={d.date} />
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{k.closeTitle}</h2>
            <CountForm key={d.date} t={t} locale={locale} date={d.date} expected={d.expected} denominations={d.denominations} currency={d.currency} />
          </Card>
        </div>
      )}
      {d.can_start && !d.locked && (
        <Card>
          <h2 className="mb-1 font-semibold">{k.startTitle}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.startHelp}</p>
          <StartForm t={t} locale={locale} date={d.date} />
        </Card>
      )}
      {history.closings.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">{k.history}</h2>
          <ul className="divide-y divide-sand-100">
            {history.closings.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className="min-w-0">
                  <Link href={`/${locale}/school/cash?date=${x.date}`} className="font-medium hover:underline">{day(x.date)}</Link>
                  <span className="block text-xs text-ink-500">
                    {x.state === "reopened" ? `${k.reopenedBy.replace("{name}", x.reopened_by)} · ${x.reopen_reason}` : [k.closedBy.replace("{name}", x.by), x.reason].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="flex items-center gap-3 tabular-nums">
                  <span>{money(x.counted)}</span>
                  {x.difference !== 0 && <span className="text-danger-700">{money(x.difference)}</span>}
                  {x.state === "closed" && print(x.id)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
