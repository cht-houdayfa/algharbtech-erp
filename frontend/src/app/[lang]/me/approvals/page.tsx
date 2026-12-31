import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { getInbox, getSubstitute } from "@/lib/selfservice";
import { inputClass } from "@/components/ui";
import { arrow, ClockRecords, MePage, Summary } from "../common";
import { ActionForm, DecideForm } from "../forms";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** What waits for the signed-in user's decision, and who decides in their place when they are away. */
export default async function Page() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.me;
  return (
    <MePage dict={dict} locale={locale} path="/me/approvals" active="approvals"
      load={async (key) => ({ rows: await getInbox(key, locale), substitute: await getSubstitute(key, locale) })}
      render={({ rows, substitute }) => (
        <>
          {rows.length === 0 && <Card><p className="text-sm text-ink-500">{t.inboxEmpty}</p></Card>}
          {rows.map((row) => (
            <Card key={row.id}>
              <Link href={`/${locale}/me/requests/${row.id}`} className="font-semibold text-brand-700 hover:underline"><bdi>{row.employee}</bdi> · {row.type}</Link>
              <p><Summary t={t} locale={locale} row={row} /></p>
              {row.note && <p className="mt-1 text-sm">{row.note}</p>}
              {row.balance !== null && <p className="mt-1 text-sm text-ink-500">{t.theirBalance.replace("{count}", String(row.balance))}</p>}
              {row.away.length > 0 && <p className="mt-1 text-sm text-warning-700">{t.alsoAway} <bdi>{row.away.join("، ")}</bdi></p>}
              {row.code === "overtime" && <div className="mt-1"><ClockRecords t={t} clocked={row.clocked} /></div>}
              <div className="mt-3"><DecideForm t={t} locale={locale} requestId={row.id} canRefuse={row.can_refuse} /></div>
            </Card>
          ))}
          <Card>
            <h2 className="font-semibold">{t.substitute}</h2>
            <p className="mb-3 text-sm text-ink-500">{t.substituteHelp}</p>
            <ActionForm t={t} locale={locale} op="standing" label={t.save} variant="secondary">
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                <span>{t.standing}</span>
                <select name="user_id" key={String(substitute.standing)} defaultValue={substitute.standing || ""} className={inputClass}>
                  <option value="">{t.nobody}</option>
                  {substitute.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            </ActionForm>
            <h3 className="mb-2 mt-4 text-sm font-semibold">{t.period}</h3>
            <ul className="mb-3 flex flex-col gap-2 text-sm">
              {substitute.periods.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span><bdi>{p.delegate}</bdi> · <bdi>{formatDate(p.date_from, locale)}</bdi> {arrow(locale)} <bdi>{formatDate(p.date_to, locale)}</bdi></span>
                  <ActionForm t={t} locale={locale} op="substituteRemove" hidden={{ delegation_id: p.id }} label={t.remove} variant="ghost" />
                </li>
              ))}
            </ul>
            <ActionForm t={t} locale={locale} op="substitute" label={t.add} variant="secondary" className="grid gap-2 sm:grid-cols-3">
              <select name="user_id" required defaultValue="" aria-label={t.substitute} className={inputClass}>
                <option value="" disabled>{t.substitute}</option>
                {substitute.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input type="date" name="date_from" required aria-label={t.from} className={inputClass} />
              <input type="date" name="date_to" required aria-label={t.to} className={inputClass} />
            </ActionForm>
          </Card>
        </>
      )} />
  );
}
