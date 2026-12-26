import Link from "next/link";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatQty } from "@/lib/format";
import type { StockAlerts } from "@/lib/replenishment";

/** Lots expired or about to expire, and products below their minimum: links to act on each. */
export function StockAlertsCard({ d, locale, alerts }: { d: Dictionary["dashboard"]; locale: Locale; alerts: StockAlerts }) {
  const s = d.stockAlerts;
  const total = alerts.expired.count + alerts.expiring.count + alerts.low.count;
  const groups = [
    { key: "expired", tone: "danger" as Tone, href: "/inventory/lots?filter=expired", count: alerts.expired.count,
      items: alerts.expired.items.map((i) => ({ id: `${i.product_id}-${i.lot}`, title: i.product, sub: `${i.lot} · ${formatQty(i.qty, locale)} ${i.uom} · ${formatDate(i.expiry, locale)}` })) },
    { key: "expiring", tone: "warning" as Tone, href: "/inventory/lots?filter=expiring", count: alerts.expiring.count,
      items: alerts.expiring.items.map((i) => ({ id: `${i.product_id}-${i.lot}`, title: i.product, sub: `${i.lot} · ${formatQty(i.qty, locale)} ${i.uom} · ${formatDate(i.expiry, locale)}` })) },
    { key: "low", tone: "warning" as Tone, href: "/purchases/replenishment", count: alerts.low.count,
      items: alerts.low.items.map((i) => ({ id: `${i.product_id}-${i.warehouse}`, title: i.product, sub: s.lowLine.replace("{forecast}", formatQty(i.forecast, locale)).replace("{min}", formatQty(i.min, locale)).replace("{warehouse}", i.warehouse) })) },
  ] as const;
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{s.title}</h2>
        <Badge tone={total ? "warning" : "success"}>{total ? s.open.replace("{n}", String(total)) : s.allGood}</Badge>
      </div>
      {total === 0 ? <p className="text-sm text-ink-500">{s.none}</p> : (
        <div className="flex flex-col divide-y divide-sand-200 text-sm">
          {groups.filter((g) => g.count > 0).map((g) => (
            <div key={g.key} className="py-2.5 first:pt-0 last:pb-0">
              <Link href={`/${locale}${g.href}`} className="mb-1 flex items-center justify-between gap-2 font-medium hover:text-brand-700 hover:underline">
                <span>{s.groups[g.key]}</span>
                <Badge tone={g.tone}>{g.count}</Badge>
              </Link>
              <ul className="flex flex-col gap-1">
                {g.items.map((i) => (
                  <li key={i.id} className="text-xs text-ink-500"><span className="text-ink-900">{i.title}</span> · <bdi>{i.sub}</bdi></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
