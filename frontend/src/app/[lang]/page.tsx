import Link from "next/link";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";

// Demo data until the Odoo connection (BFF) is in place.
const invoices = [
  { number: "FAC-2026-0412", customer: "Souk Pro SARL", date: "2026-12-04", amount: 48600, status: "sent" },
  { number: "FAC-2026-0411", customer: "Oasis Agro SA", date: "2026-12-02", amount: 126000, status: "paid" },
  { number: "FAC-2026-0410", customer: "Atlas Logistique", date: "2026-11-21", amount: 18240, status: "overdue" },
  { number: "FAC-2026-0409", customer: "Riad Fès Hôtel", date: "2026-11-18", amount: 9350, status: "draft" },
] as const;

const statusTone: Record<string, Tone> = { paid: "success", sent: "brand", draft: "neutral", overdue: "danger" };

export default async function Dashboard() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const d = dict.dashboard;
  const kpis = [
    { label: d.kpis.revenue, value: formatMAD(842300, locale), delta: "+12%" },
    { label: d.kpis.receivables, value: formatMAD(193840, locale), delta: "-4%" },
    { label: d.kpis.vatDue, value: formatMAD(61250, locale) },
    { label: d.kpis.employees, value: "37" },
  ];
  const deadlines = [
    { label: d.deadlineItems.cnss, date: "2026-12-10" },
    { label: d.deadlineItems.ir, date: "2026-12-31" },
    { label: d.deadlineItems.vat, date: "2026-12-31" },
  ];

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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <p className="text-sm text-ink-500">{k.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums"><bdi>{k.value}</bdi></p>
            {k.delta && <p className="mt-1 text-xs text-ink-500"><span dir="ltr" className="font-semibold text-brand-700">{k.delta}</span> {d.vsLastMonth}</p>}
          </Card>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">{d.recentInvoices}</h2>
            <span className="text-sm text-brand-700">{d.viewAll}</span>
          </div>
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
                {invoices.map((inv) => (
                  <tr key={inv.number} className="border-b border-sand-100 last:border-0">
                    <td className="py-3 pe-4 font-medium"><bdi>{inv.number}</bdi></td>
                    <td className="py-3 pe-4">{inv.customer}</td>
                    <td className="py-3 text-ink-500">{formatDate(inv.date, locale)}</td>
                    <td className="py-3 tabular-nums">{formatMAD(inv.amount, locale)}</td>
                    <td className="py-3"><Badge tone={statusTone[inv.status]}>{d.statuses[inv.status]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
    </Shell>
  );
}
