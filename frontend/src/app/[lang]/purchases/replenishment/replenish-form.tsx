"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge, Button, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney, formatQty } from "@/lib/format";
import type { ReplenishRow } from "@/lib/replenishment";
import { replenish, type ReplenishState } from "./actions";

type Choice = { selected: boolean; qty: string; supplierId: string };

/** Products to order, each with its quantity and supplier: one request for quotation per supplier. */
export function ReplenishForm({ t, locale, rows, suppliers }: {
  t: Dictionary["replenishment"]; locale: Locale; rows: ReplenishRow[]; suppliers: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState<ReplenishState, FormData>(replenish, {});
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const choice = (r: ReplenishRow): Choice => choices[r.id] ?? { selected: true, qty: String(r.qty), supplierId: r.supplier_id ? String(r.supplier_id) : "" };
  const update = (r: ReplenishRow, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [r.id]: { ...choice(r), ...patch } }));
  const lines = rows.map((r) => ({ id: r.id, ...choice(r) }));
  const selected = lines.filter((l) => l.selected).length;
  const known = t.errors as Record<string, string>;
  // Suppliers already on a row but missing from the list (e.g. a person, not a company) stay choosable.
  const options = [...suppliers];
  for (const r of rows) if (r.supplier_id && !options.some((s) => s.id === r.supplier_id)) options.push({ id: r.supplier_id, name: r.supplier });

  return (
    <div className="flex flex-col gap-6">
      {state.orders && state.orders.length > 0 && (
        <Card className="bg-success-100 ring-success-100">
          <p className="mb-2 text-sm font-semibold text-success-700">{t.created.replace("{n}", String(state.orders.length))}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {state.orders.map((o) => (
              <li key={o.id}>
                <Link href={`/${locale}/purchases/orders/${o.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{o.name}</bdi></Link>
                {" · "}{o.supplier}{" · "}<bdi>{formatMoney(o.amount, o.currency, locale)}</bdi>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {rows.length === 0 ? (
        <Card><p className="py-6 text-center text-sm text-ink-500">{t.empty}</p></Card>
      ) : (
        <form action={action}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="lines" value={JSON.stringify(lines)} />
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-3 text-start font-medium"><span className="sr-only">{t.order}</span></th>
                    <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.warehouse}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.onHand}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.forecast}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.min}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.qty}</th>
                    <th className="py-2 text-start font-medium">{t.supplier}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const c = choice(r);
                    return (
                      <tr key={r.id} className={`border-b border-sand-100 last:border-0 ${c.selected ? "" : "opacity-50"}`}>
                        <td className="py-3 pe-3">
                          <input type="checkbox" checked={c.selected} onChange={(e) => update(r, { selected: e.target.checked })}
                            aria-label={`${t.order} ${r.product}`} className="size-4 accent-brand-600" />
                        </td>
                        <td className="py-3 pe-4">
                          <Link href={`/${locale}/inventory/${r.product_id}`} className="font-medium text-brand-700 hover:underline">{r.product}</Link>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-ink-500">
                            {r.code && <bdi>{r.code}</bdi>}
                            <Badge tone={r.reason === "min" ? "warning" : "danger"}>{t.reasons[r.reason]}</Badge>
                          </span>
                        </td>
                        <td className="py-3 pe-4">{r.warehouse}</td>
                        <td className="py-3 pe-4 text-end tabular-nums">{formatQty(r.on_hand, locale)}</td>
                        <td className={`py-3 pe-4 text-end tabular-nums ${r.forecast < 0 ? "text-danger-700" : ""}`}>{formatQty(r.forecast, locale)}</td>
                        <td className="py-3 pe-4 text-end tabular-nums">{r.min ? formatQty(r.min, locale) : "—"}</td>
                        <td className="py-3 pe-4">
                          <div className="w-28">
                            <input inputMode="decimal" dir="ltr" value={c.qty} disabled={!c.selected} onChange={(e) => update(r, { qty: e.target.value })}
                              aria-label={`${t.qty} ${r.product}`} className={inputClass} />
                          </div>
                          <span className="mt-0.5 block text-xs text-ink-500">{r.uom}</span>
                        </td>
                        <td className="py-3">
                          <div className="w-56">
                          <select value={c.supplierId} disabled={!c.selected} onChange={(e) => update(r, { supplierId: e.target.value })}
                            aria-label={`${t.supplier} ${r.product}`} className={inputClass}>
                            <option value="">{t.chooseSupplier}</option>
                            {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          </div>
                          {r.supplier_id && String(r.supplier_id) === c.supplierId ? (
                            <span className="mt-0.5 block text-xs text-ink-500"><bdi>{formatMoney(r.price, r.currency, locale)}</bdi> / {r.uom}</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {state.error && (
              <p role="alert" className="mt-4 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">
                {known[state.error] ?? `${t.errors.generic} ${state.error}`}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-500">{t.help}</p>
              <Button disabled={pending || selected === 0}>{pending ? t.working : t.submit.replace("{n}", String(selected))}</Button>
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}
