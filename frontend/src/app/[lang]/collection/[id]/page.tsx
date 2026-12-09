import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { BUCKETS, getCollectionCustomer, type CustomerDetail } from "@/lib/collection";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner, PromiseForm, SendForm } from "../collection-forms";
import { DaysBadge, LevelBadge } from "../collection-shared";

type Params = Promise<{ id: string }>;

export default async function CollectionCustomerPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="collection" path="/collection">
      <Link href={`/${locale}/collection`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.collection.back}</Link>
      <Suspense><DoneBanner t={dict.collection} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <CustomerView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function CustomerView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.collection;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let c: CustomerDetail | null;
  try {
    c = Number.isInteger(id) && id > 0 ? await getCollectionCustomer(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) c = null;
    else throw e;
  }
  if (!c) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n || 0, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const lastLevel = Math.max(0, ...c.invoices.filter((i) => i.days_overdue > 0).map((i) => i.level));
  const langName = t.langs[(c.lang.slice(0, 2) || "fr") as "ar" | "fr" | "en"] ?? c.lang;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <h1 className="text-2xl font-bold"><bdi>{c.name}</bdi></h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
            {c.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
            {c.ice && <span dir="ltr">ICE {c.ice}</span>}
            {c.email ? <span dir="ltr">{c.email}</span> : <span className="text-warning-700">{t.noEmail}</span>}
            {c.phone && <span dir="ltr">{c.phone}</span>}
            {c.lang && <span>{t.emailLang.replace("{lang}", langName)}</span>}
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-500">{t.totalLabel}</dt><dd className="text-lg font-bold tabular-nums">{money(c.total)}</dd></div>
            <div><dt className="text-xs text-ink-500">{t.overdueLabel}</dt><dd className="text-lg font-bold tabular-nums text-danger-700">{money(c.overdue)}</dd></div>
            <div><dt className="text-xs text-ink-500">{t.oldest}</dt><dd className="text-lg font-bold tabular-nums">{c.oldest_days ? t.daysShort.replace("{n}", String(c.oldest_days)) : "—"}</dd></div>
            {c.credits > 0 ? (
              <div><dt className="text-xs text-ink-500">{t.netLabel}</dt><dd className="text-lg font-bold tabular-nums">{money(c.net_overdue)}</dd></div>
            ) : (
              <div><dt className="text-xs text-ink-500">{t.buckets.d90_plus}</dt><dd className="text-lg font-bold tabular-nums">{money(c.buckets.d90_plus)}</dd></div>
            )}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {BUCKETS.filter((b) => c.buckets[b]).map((b) => (
              <span key={b} className="rounded-full bg-sand-100 px-2.5 py-1">{t.buckets[b]}: <strong className="tabular-nums">{money(c.buckets[b])}</strong></span>
            ))}
          </div>
        </Card>

        <Card className="p-0">
          <h2 className="px-5 pt-5 font-semibold">{t.openInvoices}</h2>
          <p className="px-5 pb-3 text-xs text-ink-500">{t.promiseHelp}</p>
          {c.invoices.length === 0 ? <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.noInvoices}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-y border-sand-200">
                    <th className="px-4 py-3 text-start font-medium">{t.invoice}</th>
                    <th className="px-4 py-3 text-start font-medium">{t.dueDate}</th>
                    <th className="px-4 py-3 text-end font-medium">{t.residual}</th>
                    <th className="px-4 py-3 text-start font-medium">{t.lastReminder}</th>
                    <th className="px-4 py-3 text-start font-medium">{t.promise}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.invoices.map((i) => (
                    <tr key={i.id} className="border-b border-sand-200 align-top last:border-0">
                      <td className="px-4 py-3">
                        <Link href={`/${locale}/invoices/${i.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{i.name}</bdi></Link>
                        {i.ref && <span className="block text-xs text-ink-500"><bdi>{i.ref}</bdi></span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="block whitespace-nowrap">{formatDate(i.due_date, locale)}</span>
                        <DaysBadge t={t} days={i.days_overdue} />
                      </td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(i.residual)}</td>
                      <td className="px-4 py-3">
                        <LevelBadge t={t} level={i.level} />
                        {i.last_reminder && <span className="block text-xs text-ink-500">{formatDate(i.last_reminder, locale)}</span>}
                      </td>
                      <td className="px-4 py-3">
                        {c.can_send ? (
                          <PromiseForm t={t} locale={locale} id={c.id} moveId={i.id} date={i.promise_date || ""} note={i.promise_note} today={today} />
                        ) : i.promise_date ? <span>{formatDate(i.promise_date, locale)} <bdi>{i.promise_note}</bdi></span> : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {c.credit_lines.length > 0 && (
          <Card className="p-0">
            <h2 className="px-5 pt-5 font-semibold">{t.creditsTitle}</h2>
            <p className="px-5 pb-3 text-xs text-ink-500">{t.creditsHelp}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-y border-sand-200">
                    <th className="px-4 py-3 text-start font-medium">{t.document}</th>
                    <th className="px-4 py-3 text-start font-medium">{t.date}</th>
                    <th className="px-4 py-3 text-end font-medium">{t.amount}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.credit_lines.map((l) => (
                    <tr key={`${l.id}-${l.date}`} className="border-b border-sand-200 last:border-0">
                      <td className="px-4 py-3">
                        <Badge tone={l.kind === "refund" ? "brand" : "success"}>{t.creditKinds[l.kind]}</Badge>{" "}
                        {l.kind === "refund" ? (
                          <Link href={`/${locale}/invoices/${l.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{l.name}</bdi></Link>
                        ) : <bdi className="font-medium">{l.name}</bdi>}
                        {l.ref && <span className="block text-xs text-ink-500"><bdi>{l.ref}</bdi></span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatDate(l.date, locale)}</td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums text-success-700">−{money(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <div className="flex flex-col gap-6">
        {c.can_send && c.overdue > 0 && (
          <Card>
            <h2 className="mb-1 font-semibold">{t.sendTitle}</h2>
            <p className="mb-3 text-xs text-ink-500">
              {c.suggested_level ? t.suggested.replace("{level}", t.levels[String(c.suggested_level) as "1" | "2" | "3"])
                : c.credits > 0 && !c.net_overdue ? t.coveredHelp : t.noSuggestion}
            </p>
            {c.credits > 0 && c.net_overdue > 0 && (
              <p className="mb-3 rounded-xl bg-sand-100 px-3 py-2 text-xs">{t.netClaim.replace("{amount}", formatMAD(c.net_overdue, locale))}</p>
            )}
            <p className="mb-3 text-xs text-ink-500">{c.attach_pdf ? t.pdfOn : t.pdfOff}{c.auto && ` ${t.autoOnHelp}`}</p>
            {c.email ? <SendForm t={t} locale={locale} id={c.id} suggested={c.suggested_level} lastLevel={lastLevel} email={c.email} />
              : <p className="rounded-xl bg-warning-100 px-3 py-2 text-sm text-warning-700">{t.noEmailHelp}</p>}
          </Card>
        )}
        <Card>
          <h2 className="mb-3 font-semibold">{t.historyTitle}</h2>
          {c.reminders.length === 0 ? <p className="text-sm text-ink-500">{t.noHistory}</p> : (
            <ul className="flex flex-col gap-3 text-sm">
              {c.reminders.map((r) => (
                <li key={r.id} className="border-t border-sand-200 pt-3 first:border-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <LevelBadge t={t} level={r.level} />
                      {r.auto && <Badge tone="neutral">{t.autoBadge}</Badge>}
                    </span>
                    <span className="text-xs text-ink-500">{formatDate(r.date.slice(0, 10), locale)}</span>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">
                    {t.historyLine.replace("{amount}", formatMAD(r.amount, locale)).replace("{n}", String(r.invoices.length)).replace("{user}", r.auto ? t.autoUser : r.user)}
                    {r.credits > 0 && ` · ${t.creditsDeducted.replace("{amount}", formatMAD(r.credits, locale))}`}
                    {r.pdf > 0 && ` · ${t.pdfCount.replace("{n}", String(r.pdf))}`}
                  </p>
                  <p className="text-xs text-ink-500" dir="ltr">{r.email} · {t.mailStates[r.state as keyof typeof t.mailStates] ?? r.state}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <p className="text-xs text-ink-500">{t.disclaimer}</p>
      </div>
    </div>
  );
}
