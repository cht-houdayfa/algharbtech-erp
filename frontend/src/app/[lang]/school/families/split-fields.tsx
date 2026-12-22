"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Owed } from "@/lib/school";

const num = (s: string) => { const n = Number(s.replace(",", ".").replace(/\s/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };
export const splitName = (o: Pick<Owed, "student_id" | "kind">) => `s_${o.student_id}_${o.kind}`;

/** One amount per pupil and fee the family owes (fields s_<pupil>_<fee>), with their total. */
export function SplitFields({ t, owed, values, onTotal }: {
  t: Dictionary["school"]; owed: Owed[]; values: Record<string, string>; onTotal?: (total: number) => void;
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
            <li key={name} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{o.student || t.pay.otherFees}</span>
                <span className="text-xs text-ink-500">{o.label} · {t.pay.owedAmount.replace("{amount}", o.residual.toFixed(2))}</span>
              </span>
              <button type="button" onClick={() => set(name, o.residual.toFixed(2))} className="text-xs font-semibold text-brand-700 hover:underline">{t.pay.all}</button>
              <input name={name} inputMode="decimal" dir="ltr" value={parts[name] ?? ""} aria-label={`${o.student || t.pay.otherFees} ${o.label}`}
                onChange={(e) => set(name, e.target.value)} className={`${inputClass} w-28 py-1.5 text-end`} />
            </li>
          );
        })}
      </ul>
      <p className="text-sm font-semibold">{t.pay.splitTotal} <bdi dir="ltr" className="tabular-nums">{total.toFixed(2)}</bdi></p>
    </div>
  );
}
