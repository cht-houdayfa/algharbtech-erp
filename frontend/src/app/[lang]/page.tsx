import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getDashboard, upcomingDeadlines } from "@/lib/data";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "./created-banner";

const statusTone: Record<string, Tone> = { paid: "success", sent: "brand", draft: "neutral", overdue: "danger" };

export default async function DashboardPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const d = dict.dashboard;
  return (
    <Shell locale={locale} dict={dict} active="dashboard" path="">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">{d.greeting}</p>
          <h1 className="text-2xl font-bold">{d.title}</h1>
        </div>
        <Link href={`/${locale}/invoices/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {d.newInvoice}
        </Link>
      </div>
      <Suspense>
        <CreatedBanner template={d.created} />
      </Suspense>
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardData dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid animate-pulse gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 rounded-card bg-sand-100" />)}
    </div>
  );
}

async function DashboardData({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const d = dict.dashboard;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getDashboard(locale, session?.key ?? null);
  } catch (e) {
    // Key revoked or expired on the Odoo side: sign in again.
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{d.noAccess}</p></Card>;
    }
    throw e;
  }
  const due = upcomingDeadlines();
  const kpis = [
    { label: d.kpis.revenue, value: formatMAD(data.revenue, locale) },
    { label: d.kpis.receivables, value: formatMAD(data.receivables, locale) },
    { label: d.kpis.vatDue, value: formatMAD(data.outputVat, locale) },
    { label: d.kpis.employees, value: String(data.employees) },
  ];
  const deadlines = [
    { label: d.deadlineItems.cnss, date: due.cnss },
    { label: d.deadlineItems.ir, date: due.ir },
    { label: d.deadlineItems.vat, date: due.vat },
  ];

  return (
    <>
      <p className="mb-4">
        <Badge tone={data.source === "odoo" ? "success" : "warning"}>{data.source === "odoo" ? d.liveData : d.demoData}</Badge>
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <p className="text-sm text-ink-500">{k.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums"><bdi>{k.value}</bdi></p>
          </Card>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">{d.recentInvoices}</h2>
            <Link href={`/${locale}/invoices`} className="text-sm text-brand-700 hover:underline">{d.viewAll}</Link>
          </div>
          {data.invoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-500">{d.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    {(["number", "customer", "date", "amount", "status"] as const).map((c) => (
                      <th key={c} className="py-2 text-start font-medium">{d.columns[c]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4 font-medium"><Link href={`/${locale}/invoices/${inv.id}`} className="text-brand-700 hover:underline"><bdi>{inv.number}</bdi></Link></td>
                      <td className="py-3 pe-4">{inv.customer}</td>
                      <td className="py-3 text-ink-500">{formatDate(inv.date, locale)}</td>
                      <td className="py-3 tabular-nums">{formatMAD(inv.amount, locale)}</td>
                      <td className="py-3"><Badge tone={statusTone[inv.status]}>{d.statuses[inv.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">{d.deadlines}</h2>
            <ul className="flex flex-col gap-3 text-sm">
              {deadlines.map((x) => (
                <li key={x.label} className="flex items-center justify-between gap-3">
                  <span>{x.label}</span>
                  <Badge tone="warning">{formatDate(x.date, locale)}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="bg-brand-50 ring-brand-100">
            <h2 className="font-semibold text-brand-900">{d.einvoice.title}</h2>
            <p className="mt-2 text-sm text-brand-700">{d.einvoice.body}</p>
          </Card>
        </div>
      </div>
    </>
  );
}
