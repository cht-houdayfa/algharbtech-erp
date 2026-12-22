"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { formatMoney } from "@/lib/format";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Owed } from "@/lib/school";

const num = (s: string) => { const n = Number(s.replace(",", ".").replace(/\s/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };
export const splitName = (o: Pick<Owed, "student_id" | "kind">) => `s_${o.student_id}_${o.kind}`;

/** One amount per pupil and fee the family owes (fields s_<pupil>_<fee>), with their total. */
export function SplitFields({ t, locale, owed, values, onTotal }: {
  t: Dictionary["school"]; locale: Locale; owed: Owed[]; values: Record<string, string>; onTotal?: (total: number) => void;
}) {
  const [parts, setParts] = useState<Record<string, string>>(() => Object.fromEntries(owed.map((o) => [splitName(o), values[splitName(o)] ?? ""])));
  const total = owed.reduce((sum, o) => sum + num(parts[splitName(o)] ?? ""), 0);
  const set = (name: string, value: string) => {
    const next = { ...parts, [name]: value };
    setParts(next);
    onTotal?.(owed.reduce((sum, o) => sum + num(next[splitName(o)] ?? ""), 0));
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-ink-500">{t.pay.splitHelp}</p>
      <ul className="divide-y divide-sand-100 rounded-xl ring-1 ring-sand-200">
        {owed.map((o) => {
          const name = splitName(o);
          return (
            <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-40">
                <span className="block font-medium">{o.student || t.pay.otherFees}</span>
                <span className="block text-xs text-ink-500">{o.label} · {t.pay.owedAmount.replace("{amount}", formatMoney(o.residual, undefined, locale))}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={() => set(name, o.residual.toFixed(2))} className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 ring-1 ring-brand-100 hover:bg-brand-50">{t.pay.all}</button>
                <span className="w-28"><input name={name} inputMode="decimal" dir="ltr" value={parts[name] ?? ""} aria-label={`${o.student || t.pay.otherFees} ${o.label}`}
                  onChange={(e) => set(name, e.target.value)} className={`${inputClass} py-1.5 text-end`} /></span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-sm font-semibold">{t.pay.splitTotal} <bdi className="tabular-nums">{formatMoney(total, undefined, locale)}</bdi></p>
    </div>
  );
}
