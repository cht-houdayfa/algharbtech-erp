import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import { tenantBilling } from "@/lib/saas";
import { requireSession } from "@/lib/session";
import { currentDb } from "@/lib/tenant";

type Info = { state: "" | "trial" | "active" | "suspended" | "cancelled"; trialEnd: string; plan: string; maxUsers: number; users: number; admin: boolean };
const tones: Record<Info["state"], Tone> = { "": "neutral", trial: "brand", active: "success", suspended: "danger", cancelled: "neutral" };

export default async function SubscriptionPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="subscription" path="/subscription">
      <h1 className="mb-6 text-2xl font-bold">{dict.saas.subscription.title}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Details dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Details({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  const t = dict.saas.subscription;
  if (!odooConfigured()) return <Card>{t.unavailable}</Card>;
  const session = await requireSession(locale);
  let info: Info;
  try {
    info = await odoo<Info>(session.key, "res.users", "algharb_subscription_info", {}, locale);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    return <Card>{t.unavailable}</Card>;
  }
  if (!info.admin) return <Card>{t.adminOnly}</Card>;
  const db = await currentDb();
  const billing = db ? await tenantBilling(db) : null;
  const money = (n: number) => formatMAD(n, locale);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <p className="text-sm text-ink-500">{t.plan}</p>
          <p className="mt-1 text-lg font-bold">{billing?.plan ?? info.plan ?? "—"}</p>
          {billing && <p className="text-sm text-ink-500" dir="ltr">{money(billing.price)}</p>}
        </Card>
        <Card>
          <p className="text-sm text-ink-500">{t.state}</p>
          <p className="mt-2"><Badge tone={tones[info.state]}>{t.states[info.state]}</Badge></p>
          {info.state === "trial" && info.trialEnd && (
            <p className="mt-2 text-sm text-ink-500">{t.trialUntil.replace("{date}", formatDate(info.trialEnd, locale))}</p>
          )}
        </Card>
        <Card>
          <p className="text-sm text-ink-500">{t.users}</p>
          <p className="mt-1 text-lg font-bold">
            {info.maxUsers ? t.usersOf.replace("{n}", String(info.users)).replace("{max}", String(info.maxUsers)) : info.users}
          </p>
        </Card>
        <Card>
          <p className="text-sm text-ink-500">{t.nextInvoice}</p>
          <p className="mt-1 text-lg font-bold">{billing?.nextInvoice ? formatDate(billing.nextInvoice, locale) : "—"}</p>
        </Card>
      </div>

      {!!billing?.addons?.length && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">{t.addons}</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {billing.addons.map((addon) => (
              <li key={addon.name} className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold">{addon.name}</span>
                <span className="text-ink-500">
                  {addon.price ? <><bdi dir="ltr">{money(addon.price)}</bdi> {addon.perEmployee ? t.perEmployee : t.perMonth}</> : t.included}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="mb-4 text-lg font-bold">{t.invoices}</h2>
        {!billing ? (
          <p className="text-sm text-ink-500">{t.unavailable}</p>
        ) : billing.invoices.length === 0 ? (
          <p className="text-sm text-ink-500">{t.noInvoices}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-start text-ink-500">
                <tr>
                  <th className="py-2 text-start font-medium">{t.number}</th>
                  <th className="py-2 text-start font-medium">{t.date}</th>
                  <th className="py-2 text-start font-medium">{t.due}</th>
                  <th className="py-2 text-end font-medium">{t.amount}</th>
                  <th className="py-2 text-start font-medium ps-4">{t.status}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {billing.invoices.map((inv) => (
                  <tr key={inv.id} className="border-t border-sand-100">
                    <td className="py-3 font-medium"><bdi>{inv.number}</bdi></td>
                    <td className="py-3">{inv.date ? formatDate(inv.date, locale) : "—"}</td>
                    <td className="py-3">{inv.due ? formatDate(inv.due, locale) : "—"}</td>
                    <td className="py-3 text-end"><bdi dir="ltr">{money(inv.total)}</bdi></td>
                    <td className="py-3 ps-4"><Badge tone={inv.paid ? "success" : "warning"}>{inv.paid ? dict.saas.pay.paid : dict.saas.pay.unpaid}</Badge></td>
                    <td className="py-3 text-end">
                      <Link href={`/${locale}/${inv.payPath.replace(/^[a-z]{2}\//, "")}`}
                        className={inv.paid ? "text-brand-700 hover:underline" : "rounded-xl bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700"}>
                        {inv.paid ? t.view : t.pay}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
