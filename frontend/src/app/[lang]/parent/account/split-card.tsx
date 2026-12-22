"use client";

import { useRef, useState, useTransition } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import type { Locale } from "@/i18n/config";
import type { CardForm } from "@/lib/parent";
import type { Owed } from "@/lib/school";
import { payChosen } from "../actions";

const keyOf = (o: Owed) => `${o.student_id}-${o.kind}`;

/** What the family owes by child and fee; with card payment on, the family ticks what to pay now. */
export function OwedCard({ t, s, locale, owed, currency, card }: {
  t: Dictionary["parent"]; s: Dictionary["school"]; locale: Locale; owed: Owed[]; currency: string; card: boolean;
}) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<CardForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const total = owed.filter((o) => chosen.has(keyOf(o))).reduce((sum, o) => sum + o.residual, 0);
  const toggle = (k: string) => setChosen((prev) => { const next = new Set(prev); if (next.has(k)) next.delete(k); else next.add(k); return next; });

  function pay() {
    setError(null);
    start(async () => {
      const items = owed.filter((o) => chosen.has(keyOf(o))).map((o) => ({ student_id: o.student_id, kind: o.kind }));
      const result = await payChosen(items, locale);
      if ("error" in result) {
        setError(result.error === "generic" || result.error === "session" ? t.cardError : result.error);
        return;
      }
      setForm(result);
      requestAnimationFrame(() => ref.current?.submit());
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-sand-100 text-sm">
        {owed.map((o) => (
          <li key={keyOf(o)}>
            <label className={`flex items-center gap-3 py-2.5 ${card ? "cursor-pointer" : ""}`}>
              {card && <input type="checkbox" checked={chosen.has(keyOf(o))} onChange={() => toggle(keyOf(o))} className="size-4 accent-brand-600" />}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{o.student || s.pay.otherFees}</span>
                <span className="text-xs text-ink-500">{o.label}</span>
              </span>
              <span className="font-semibold tabular-nums"><bdi>{formatMoney(o.residual, currency, locale)}</bdi></span>
            </label>
          </li>
        ))}
      </ul>
      {card && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sand-200 pt-3">
          <span className="text-sm">{t.owed.chosen} <strong className="tabular-nums"><bdi>{formatMoney(total, currency, locale)}</bdi></strong></span>
          <button type="button" onClick={pay} disabled={pending || Boolean(form) || total <= 0}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
            {pending || form ? t.cardStarting : t.owed.payChosen}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
      {form && (
        <form ref={ref} method="post" action={form.url} acceptCharset="UTF-8" className="hidden">
          {Object.entries(form.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        </form>
      )}
    </div>
  );
}
