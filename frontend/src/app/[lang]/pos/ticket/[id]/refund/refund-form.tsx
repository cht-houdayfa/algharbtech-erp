"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney, formatQty } from "@/lib/format";
import type { Ticket } from "@/lib/pos";
import { parseAmount } from "@/lib/pos-query";
import { refund, type PosFormState } from "../../../actions";

/** Quantities brought back per receipt line, and how the customer is paid back. */
export function RefundForm({ t, locale, ticket }: { t: Dictionary["pos"]; locale: Locale; ticket: Ticket }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(refund, {});
  const [qty, setQty] = useState<Record<number, string>>({});
  // Bought on credit: taken off the account rather than paid out, unless the cashier decides otherwise.
  const onCredit = ticket.payments.some((p) => p.type === "pay_later");
  const money = (n: number) => formatMoney(n, ticket.currency, locale);
  const total = ticket.lines.reduce((s, l) => {
    const q = parseAmount(qty[l.id]);
    return s + (Number.isFinite(q) && l.qty ? (l.total / l.qty) * q : 0);
  }, 0);
  const known = t.errors as Record<string, string>;
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="order" value={ticket.id} />
      <Card className="xl:col-span-2">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.sold}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.returnable}</th>
                <th className="py-2 text-start font-medium">{t.broughtBack}</th>
              </tr>
            </thead>
            <tbody>
              {ticket.lines.map((l) => (
                <tr key={l.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-3 pe-4">{l.name}{l.lot && <span className="block text-xs text-ink-500">{t.lot} <bdi>{l.lot}</bdi></span>}
                    <span className="block text-xs text-ink-500"><bdi>{money(l.unit)}</bdi>{l.discount ? ` (−${formatQty(l.discount, locale)}%)` : ""}</span></td>
                  <td className="py-3 pe-4 text-end tabular-nums">{formatQty(l.qty, locale)}</td>
                  <td className="py-3 pe-4 text-end tabular-nums">{formatQty(l.refundable, locale)}</td>
                  <td className="py-3">
                    <div className="w-24">
                      <input name={`line_${l.id}`} inputMode="decimal" dir="ltr" disabled={l.refundable <= 0} placeholder="0"
                        value={qty[l.id] ?? ""} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
                        aria-label={`${t.broughtBack} ${l.name}`} className={inputClass} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-4">
          <p className="flex items-center justify-between text-lg font-bold"><span>{t.toRefund}</span><bdi className="tabular-nums">{money(Math.round(total * 100) / 100)}</bdi></p>
          <Field label={t.refundWith}>
            <select name="method" className={inputClass} defaultValue={(onCredit ? ticket.methods.find((m) => m.type === "pay_later") : undefined)?.id ?? ticket.methods[0]?.id}>
              {ticket.methods.map((m) => <option key={m.id} value={m.id}>{m.type === "cash" ? t.cash : m.type === "pay_later" ? t.credit.method : m.name}</option>)}
            </select>
          </Field>
          {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
          <Button variant="danger" disabled={pending || total <= 0}>{pending ? t.working : t.confirmRefund}</Button>
        </div>
      </Card>
    </form>
  );
}
