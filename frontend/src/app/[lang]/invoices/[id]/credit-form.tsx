"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import type { CreditInfo } from "@/lib/invoices";
import { creditInvoice, type ActionState } from "./actions";

type T = Dictionary["credit"];

function Choice({ name, value, checked, onPick, label, help }: {
  name: string; value: string; checked?: boolean; onPick?: () => void; label: string; help?: string;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="radio" name={name} value={value} required checked={checked} onChange={onPick} className="mt-1" />
      <span>{label}{help && <span className="block text-xs text-ink-500">{help}</span>}</span>
    </label>
  );
}

/** Corrects a validated invoice in full, or some lines and amounts of it, with a credit note. */
export function CreditForm({ t, locale, id, info, currency, date, today }: {
  t: T; locale: Locale; id: number; info: CreditInfo; currency: string;
  /** The invoice's own date: the credit note cannot come before it. */
  date: string | null; today: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(creditInvoice, {});
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"full" | "part">("full");
  const [rest, setRest] = useState<"keep" | "refund">("keep");
  const [rebill, setRebill] = useState<"" | "0" | "1">("");
  const [reason, setReason] = useState("");
  const [day, setDay] = useState(date && date > today ? date : today);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const money = (n: number) => <bdi>{formatMoney(n, currency, locale)}</bdi>;
  const lines = info.lines.filter((l) => l.left > 0);
  const total = scope === "full" ? info.left : Object.values(picked).reduce((s, v) => s + (Number(v) || 0), 0);
  const known = t.errors as Record<string, string>;
  if (!open) return <Button type="button" onClick={() => setOpen(true)}>{t.button}</Button>;
  const toggle = (line: number, left: number) => setPicked((p) => {
    if (!(line in p)) return { ...p, [line]: left.toFixed(2) };
    return Object.fromEntries(Object.entries(p).filter(([k]) => Number(k) !== line));
  });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t.scope}</legend>
        <Choice name="scope" value="full" checked={scope === "full"} onPick={() => setScope("full")}
          label={info.credits.length > 0 ? t.rest : t.full} />
        <Choice name="scope" value="part" checked={scope === "part"} onPick={() => setScope("part")} label={t.part} help={t.partHelp} />
      </fieldset>
      {scope === "part" && (
        <ul className="divide-y divide-sand-100 rounded-xl px-3 ring-1 ring-sand-200">
          {lines.map((l) => (
            <li key={l.id} className="py-2.5 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" name="line" value={l.id} checked={l.id in picked} onChange={() => toggle(l.id, l.left)} className="mt-1" />
                <span className="min-w-0 flex-1 break-words">{l.name}
                  <span className="block text-xs text-ink-500">{t.left} {money(l.left)}</span></span>
              </label>
              {l.id in picked && (
                <input name={`amount_${l.id}`} type="number" min={0.01} max={l.left} step="0.01" required dir="ltr" aria-label={`${t.amount}: ${l.name}`}
                  value={picked[l.id]} onChange={(e) => setPicked((p) => ({ ...p, [l.id]: e.target.value }))} className={`${inputClass} mt-2`} />
              )}
            </li>
          ))}
        </ul>
      )}
      <Field label={t.reason}>
        <input name="reason" required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonExample} className={inputClass} />
      </Field>
      <p className="-mt-2 text-xs text-ink-500">{t.reasonHelp}</p>
      <Field label={t.date}>
        <input name="date" type="date" required min={date ?? undefined} max={date && date > today ? date : today} value={day}
          onChange={(e) => setDay(e.target.value)} className={inputClass} />
      </Field>
      {info.school && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t.fee}</legend>
          <Choice name="rebill" value="1" checked={rebill === "1"} onPick={() => setRebill("1")} label={t.rebill} help={t.rebillHelp} />
          <Choice name="rebill" value="0" checked={rebill === "0"} onPick={() => setRebill("0")} label={t.drop} help={t.dropHelp} />
        </fieldset>
      )}
      {info.paid > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t.paidPart}</legend>
          <Choice name="rest" value="keep" checked={rest === "keep"} onPick={() => setRest("keep")} label={t.keep} help={t.keepHelp} />
          <Choice name="rest" value="refund" checked={rest === "refund"} onPick={() => setRest("refund")} label={t.refund} help={t.refundHelp} />
        </fieldset>
      )}
      <p className="flex justify-between border-t border-sand-200 pt-3 text-sm font-bold"><span>{t.total}</span><span className="tabular-nums">{money(total)}</span></p>
      <p className="text-xs text-ink-500">{t.final}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || total <= 0}>{pending ? t.saving : t.confirm}</Button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-ink-500 hover:underline">{t.cancel}</button>
      </div>
      {state.error && <p role="alert" className="text-sm text-danger-700">{known[state.error] ?? state.error}</p>}
    </form>
  );
}
