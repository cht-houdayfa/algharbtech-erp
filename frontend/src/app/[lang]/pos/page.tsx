import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDateTime, formatMoney } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { posOverview } from "@/lib/pos";
import { requireSession } from "@/lib/session";
import { warehouseOptions } from "@/lib/warehouses";
import { CreateForm, CreditToggle, OpenForm } from "./register-forms";
import { stateTone } from "./state-tone";

export default async function PosPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.pos;
  return (
    <Shell locale={locale} dict={dict} active="pos" path="/pos">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.pos;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let data, warehouses;
  try {
    [data, warehouses] = await Promise.all([posOverview(locale, session.key), warehouseOptions(locale, session.key)]);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        {data.registers.length === 0 && <Card><p className="py-6 text-center text-sm text-ink-500">{t.none}</p></Card>}
        <div className="grid gap-4 md:grid-cols-2">
          {data.registers.map((r) => {
            const s = r.session;
            return (
              <Card key={r.id}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold">{r.name}</h2>
                    <p className="text-xs text-ink-500">{r.warehouse} · {r.methods.map((m) => (m.type === "cash" ? t.cash : m.type === "pay_later" ? t.credit.method : m.name)).join(" · ")}</p>
                  </div>
                  <Badge tone={s ? stateTone[s.state] : "neutral"}>{s ? t.states[s.state] : t.states.closed}</Badge>
                </div>
                {s && s.state === "open" ? (
                  <div className="flex flex-col gap-3">
                    <dl className="grid grid-cols-2 gap-2 text-sm">
                      <div><dt className="text-ink-500">{t.since}</dt><dd className="font-medium">{s.start ? formatDateTime(s.start, locale) : "—"}</dd></div>
                      <div><dt className="text-ink-500">{t.sales}</dt><dd className="font-medium tabular-nums"><bdi>{formatMoney(s.total, s.currency, locale)}</bdi> · {s.orders}</dd></div>
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/${locale}/pos/${s.id}`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.sell}</Link>
                      <Link href={`/${locale}/pos/sessions/${s.id}`} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.closeLink}</Link>
                    </div>
                  </div>
                ) : s && s.state === "closing_control" ? (
                  <Link href={`/${locale}/pos/sessions/${s.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{t.closeLink}</Link>
                ) : (
                  <>
                    <OpenForm t={t} locale={locale} register={r.id} />
                    {data.can_manage && <CreditToggle t={t} locale={locale} register={r.id} enabled={r.credit} />}
                  </>
                )}
              </Card>
            );
          })}
        </div>
        <Card>
          <h2 className="mb-3 font-semibold">{t.closedTitle}</h2>
          {data.closed.length === 0 ? <p className="text-sm text-ink-500">{t.noClosed}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.session}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.register}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.closedAt}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.orders}</th>
                    <th className="py-2 text-end font-medium">{t.total}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.closed.map((s) => (
                    <tr key={s.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-2.5 pe-4"><Link href={`/${locale}/pos/sessions/${s.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{s.name}</bdi></Link></td>
                      <td className="py-2.5 pe-4">{s.register}</td>
                      <td className="py-2.5 pe-4 text-ink-500">{s.stop ? formatDateTime(s.stop, locale) : "—"}</td>
                      <td className="py-2.5 pe-4 text-end tabular-nums">{s.orders}</td>
                      <td className="py-2.5 text-end tabular-nums"><bdi>{formatMoney(s.total, s.currency, locale)}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      {data.can_manage && (
        <Card className="h-fit">
          <h2 className="mb-1 font-semibold">{t.newRegister}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.newHelp}</p>
          <CreateForm t={t} locale={locale} warehouses={warehouses} />
        </Card>
      )}
    </div>
  );
}
