import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMoney } from "@/lib/format";
import type { PaymentSplit } from "@/lib/school";

type Row = { id: number; date: string; journal: string; memo: string; amount: number; split?: PaymentSplit[] };

/** A family's payments, one block each, with what it paid for every pupil and fee on its own line. */
export function PaymentList({ rows, currency, locale, receiptBase, receiptLabel }: {
  rows: Row[]; currency: string; locale: Locale; receiptBase: string; receiptLabel: ReactNode;
}) {
  const money = (n: number) => <bdi>{formatMoney(n, currency, locale)}</bdi>;
  return (
    <ul className="divide-y divide-sand-100 text-sm">
      {rows.map((p) => (
        <li key={p.id} className="py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span><bdi>{formatDate(p.date, locale)}</bdi> · {p.journal}</span>
            <span className="whitespace-nowrap font-semibold tabular-nums">{money(p.amount)}</span>
          </div>
          <div className="mt-0.5 flex items-start justify-between gap-3 text-xs text-ink-500">
            <span className="min-w-0 break-words"><bdi>{p.memo}</bdi></span>
            <a href={`${receiptBase}/${p.id}`} className="shrink-0 font-semibold text-brand-700 hover:underline">{receiptLabel}</a>
          </div>
          {(p.split ?? []).length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-0.5 rounded-lg bg-sand-50 px-2.5 py-1.5 text-xs">
              {p.split!.map((x, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{x.student ? `${x.student} · ` : ""}{x.label}</span>
                  <span className="whitespace-nowrap tabular-nums">{money(x.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
