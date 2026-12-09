import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { BUCKETS, getCollectionOverview } from "@/lib/collection";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CalendarForm, DoneBanner } from "./collection-forms";
import { LevelBadge } from "./collection-shared";

export default async function CollectionPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="collection" path="/collection">
      <h1 className="text-2xl font-bold">{dict.collection.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.collection.intro}</p>
      <Suspense><DoneBanner t={dict.collection} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Overview dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Overview({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.collection;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getCollectionOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const max = Math.max(...BUCKETS.map((b) => data.totals.buckets[b]), 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{t.ageingTitle}</h2>
            <p className="text-sm text-ink-500">
              {t.totalLabel} <strong className="text-ink-900">{money(data.totals.total)}</strong>
              {" · "}{t.overdueLabel} <strong className="text-danger-700">{money(data.totals.overdue)}</strong>
              {data.totals.credits > 0 && <>{" · "}{t.creditsLabel} <strong className="text-success-700">{money(data.totals.credits)}</strong></>}
            </p>
          </div>
          <div className="grid grid-cols-5 gap-3">
            {BUCKETS.map((b) => (
              <div key={b} className="flex flex-col gap-1.5">
                <div className="flex h-24 items-end rounded-lg bg-sand-100">
                  <div className={`w-full rounded-lg ${b === "current" ? "bg-success-700/70" : b === "d1_30" ? "bg-brand-700/60" : b === "d90_plus" ? "bg-danger-700/80" : "bg-warning-700/70"}`}
                    style={{ height: `${Math.max((data.totals.buckets[b] / max) * 100, data.totals.buckets[b] ? 4 : 0)}%` }} />
                </div>
                <p className="text-xs text-ink-500">{t.buckets[b]}</p>
                <p className="text-sm font-semibold tabular-nums">{money(data.totals.buckets[b])}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          {data.can_configure ? (
            <CalendarForm t={t} locale={locale} days={data.level_days} auto={data.auto} attachPdf={data.attach_pdf} />
          ) : (
            <>
              <h2 className="mb-2 font-semibold">{t.calendarTitle}</h2>
              <p className="text-sm text-ink-500">{t.calendarRead.replace("{d1}", String(data.level_days[0]))
                .replace("{d2}", String(data.level_days[1])).replace("{d3}", String(data.level_days[2]))}</p>
              <p className="mt-2 text-sm text-ink-500">{data.auto ? t.autoOn : t.autoOff}</p>
            </>
          )}
        </Card>
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5">
          <h2 className="font-semibold">{t.customersTitle}</h2>
          {data.auto && <Badge tone="brand">{t.autoOn}</Badge>}
          <p className="text-sm text-ink-500">{t.toRemind.replace("{n}", String(data.to_remind)).replace("{total}", String(data.count))}</p>
        </div>
        {data.customers.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-y border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.customer}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.totalLabel}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.overdueLabel}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.creditsLabel}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.oldest}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.lastReminder}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.nextStep}</th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/collection/${c.id}`} className="font-semibold text-brand-700 hover:underline"><bdi>{c.name}</bdi></Link>
                      <span className="block text-xs text-ink-500">{t.invoicesCount.replace("{n}", String(c.invoices))}</span>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(c.total)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(c.overdue)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">
                      {c.credits ? <><span className="text-success-700">−{money(c.credits)}</span>
                        <span className="block text-xs text-ink-500">{t.netShort} {money(c.net_overdue)}</span></> : "—"}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{c.oldest_days ? t.daysShort.replace("{n}", String(c.oldest_days)) : "—"}</td>
                    <td className="px-4 py-3">
                      <LevelBadge t={t} level={c.level} />
                      {c.last_reminder && <span className="block text-xs text-ink-500">{formatDate(c.last_reminder, locale)}</span>}
                    </td>
                    <td className="px-4 py-3">
                      {c.promise_date ? <Badge tone="success">{t.promisedFor.replace("{date}", formatDate(c.promise_date, locale))}</Badge>
                        : c.suggested_level ? (
                          <Link href={`/${locale}/collection/${c.id}`} className="whitespace-nowrap text-sm font-semibold text-danger-700 hover:underline">
                            {t.sendLevel.replace("{level}", t.levels[String(c.suggested_level) as "1" | "2" | "3"])}
                          </Link>
                        ) : <span className="text-xs text-ink-500">
                          {c.overdue && c.credits && !c.net_overdue ? t.coveredByCredits : c.overdue ? t.waiting : t.nothing}
                        </span>}
                      {c.suggested_level && !c.email && <span className="block text-xs text-warning-700">{t.noEmail}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.disclaimer}</p>
    </div>
  );
}
