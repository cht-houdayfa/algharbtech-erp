import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getApprovals } from "@/lib/approvals";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "../created-banner";
import { Decision, RuleForm } from "./approval-actions";

export default async function ApprovalsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.approvals;
  return (
    <Shell locale={locale} dict={dict} active="approvals" path="/approvals">
      <h1 className="mb-6 text-2xl font-bold">{t.title}</h1>
      <Suspense>
        <CreatedBanner template={t.approved} param="approved" />
        <CreatedBanner template={t.rejected} param="rejected" />
        <CreatedBanner template={t.saved} param="saved" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Inbox dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Inbox({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  const t = dict.approvals;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getApprovals(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const rule = data.rule.enabled
    ? t.ruleOn.replace("{amount}", formatMAD(data.rule.amount, locale))
    : t.ruleOff;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t.purchaseOrders}</h2>
          <span className="flex items-center gap-2 text-sm text-ink-500">
            {t.count.replace("{count}", String(data.orders.length))}
            {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
          </span>
        </div>
        {!data.canApprove && data.orders.length > 0 && <p className="mb-4 text-sm text-ink-500">{t.readOnly}</p>}
        {data.orders.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-sand-100">
            {data.orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                <div className="text-sm">
                  <Link href={`/${locale}/purchases/orders/${o.id}`} className="text-base font-semibold text-brand-700 hover:underline">
                    <bdi>{o.name}</bdi>
                  </Link>
                  <p className="mt-1">{o.supplier}</p>
                  <p className="mt-1 flex flex-wrap gap-x-2 text-ink-500">
                    <bdi>{t.requestedBy.replace("{name}", o.requestedBy || "—")}</bdi>
                    {o.date && <bdi>· {formatDate(o.date, locale)}</bdi>}
                    <bdi>· {t.lines.replace("{count}", String(o.lines))}</bdi>
                  </p>
                </div>
                <div className="flex flex-col items-end gap-3">
                  <span className="text-lg font-bold tabular-nums">{money(o.total)}</span>
                  {data.canApprove && <Decision t={t} locale={locale} id={o.id} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <h2 className="mb-2 font-semibold">{t.rule}</h2>
        <p className="mb-4 text-sm text-ink-500">{rule}</p>
        {data.rule.canEdit && <RuleForm t={t} locale={locale} enabled={data.rule.enabled} amount={data.rule.amount} />}
      </Card>
    </div>
  );
}
