"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import type { Cheque, Named, Owed, PlanFrequency, PlanSettings } from "@/lib/school";
import { chequeAction, depositCheques, saveCheque, savePlan, savePlanSettings, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";
import { SplitFields } from "../families/split-fields";
import { BANKS } from "./common";

type T = Dictionary["school"];

/** The cheques that can be deposited, ticked, then the bank and the date of the deposit slip. */
export function DepositForm({ t, locale, cheques, journals, today, currency }: {
  t: T; locale: Locale; cheques: Cheque[]; journals: Named[]; today: string; currency: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(depositCheques, {});
  const k = t.cheques;
  const ready = cheques.filter((c) => c.due_date <= today);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(ready.map((c) => c.id)));
  const total = cheques.filter((c) => picked.has(c.id)).reduce((s, c) => s + c.amount, 0);
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <ul className="divide-y divide-sand-100">
        {cheques.map((c) => {
          const early = c.due_date > today;
          return (
            <li key={c.id} className="flex items-start gap-3 py-2.5 text-sm">
              <input type="checkbox" name="cheque" value={c.id} checked={picked.has(c.id)} disabled={early} onChange={() => toggle(c.id)}
                aria-label={`${c.bank} ${c.number}`} className="mt-1 size-4 accent-brand-700" />
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0">
                  <a href={`/${locale}/school/cheques/${c.id}`} className="font-medium hover:underline">{c.guardian}</a>
                  <span className="block text-xs text-ink-500">{c.bank} · <bdi dir="ltr">{c.number}</bdi>{c.drawer && <> · {c.drawer}</>}</span>
                </span>
                <span className="text-end">
                  <span className="block font-semibold tabular-nums"><bdi>{formatMoney(c.amount, currency, locale)}</bdi></span>
                  <span className={`block text-xs ${early ? "text-ink-500" : "text-success-700"}`}>
                    {(early ? k.from : k.dated).replace("{date}", formatDate(c.due_date, locale))}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.bankAccount}>
          <select name="journal" required defaultValue={state.values?.journal ?? String(journals[0]?.id ?? "")} className={inputClass}>
            {journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
        </Field>
        <Field label={k.depositDate}><input name="date" type="date" required max={today} dir="ltr" defaultValue={state.values?.date ?? today} className={inputClass} /></Field>
        <div className="flex flex-col justify-end text-sm">
          <span className="text-ink-500">{k.selected.replace("{n}", String(picked.size))}</span>
          <span className="text-lg font-bold tabular-nums"><bdi>{formatMoney(total, currency, locale)}</bdi></span>
        </div>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending || picked.size === 0}>{pending ? t.form.working : k.deposit}</Button>
    </form>
  );
}

/** One cheque, or a book of post-dated cheques (numbers that follow, one each month or each term). */
export function ChequeForm({ t, locale, families, family, today, back, replaces, amount, owed = [] }: {
  t: T; locale: Locale; families: Named[]; family: number | null; today: string; back: string; replaces?: number; amount?: number; owed?: Owed[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCheque, {});
  const k = t.cheques;
  const v = { partner: String(family ?? ""), bank: "", number: "", drawer: "", amount: amount ? String(amount) : "", due_date: today,
    received_on: today, count: "1", every: "1", note: "", split: "", ...state.values } as Record<string, string>;
  const [count, setCount] = useState(Number(v.count) || 1);
  const [split, setSplit] = useState(v.split === "1");
  const [total, setTotal] = useState(0);
  const canSplit = !replaces && owed.length > 0 && count === 1;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      {replaces && <input type="hidden" name="replaces" value={replaces} />}
      {family ? <input type="hidden" name="partner" value={family} /> : (
        <Field label={k.family}>
          <select name="partner" required defaultValue={v.partner} className={inputClass}>
            <option value="">—</option>
            {families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={k.bank}>
          <input name="bank" required list="ma-banks" maxLength={60} defaultValue={v.bank} className={inputClass} />
          <datalist id="ma-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        </Field>
        <Field label={count > 1 ? k.firstNumber : k.number}><input name="number" required maxLength={30} dir="ltr" defaultValue={v.number} className={inputClass} /></Field>
        {split && canSplit ? (
          <Field label={k.amount}><input name="amount" readOnly dir="ltr" value={total.toFixed(2)} className={`${inputClass} bg-sand-50`} /></Field>
        ) : (
          <Field label={k.amount} help={count > 1 ? k.amountEach : undefined}><input name="amount" required inputMode="decimal" dir="ltr" defaultValue={v.amount} className={inputClass} /></Field>
        )}
        <Field label={count > 1 ? k.firstDate : k.dueDate} help={k.dueDateHelp}><input name="due_date" type="date" required dir="ltr" defaultValue={v.due_date} className={inputClass} /></Field>
        <Field label={k.drawer} help={k.drawerHelp}><input name="drawer" maxLength={80} defaultValue={v.drawer} className={inputClass} /></Field>
        <Field label={k.receivedOn}><input name="received_on" type="date" max={today} dir="ltr" defaultValue={v.received_on} className={inputClass} /></Field>
      </div>
      {!replaces && (
        <div className="grid gap-3 rounded-xl bg-sand-50 p-3 sm:grid-cols-2">
          <Field label={k.count} help={k.countHelp}>
            <input name="count" type="number" min={1} max={12} dir="ltr" defaultValue={v.count} onChange={(e) => setCount(Number(e.target.value) || 1)} className={inputClass} />
          </Field>
          {count > 1 && (
            <Field label={k.every}>
              <select name="every" defaultValue={v.every} className={inputClass}>
                <option value="1">{k.everyMonth}</option>
                <option value="3">{k.everyTerm}</option>
              </select>
            </Field>
          )}
        </div>
      )}
      {canSplit && (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="split" value="1" checked={split} onChange={(e) => setSplit(e.target.checked)} className="size-4 accent-brand-600" />
            {k.splitToggle}
          </label>
          {split && <SplitFields t={t} locale={locale} owed={owed} values={v} onTotal={setTotal} />}
        </div>
      )}
      <Field label={k.note}><input name="note" maxLength={200} defaultValue={v.note} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending || (split && canSplit && total <= 0)}>{pending ? t.form.working : replaces ? k.recordReplacement : count > 1 ? k.recordMany.replace("{n}", String(count)) : k.record}</Button>
    </form>
  );
}

/** give_back / cancel: one button with a confirmation. */
export function ChequeButton({ t, locale, cheque, act, label, confirm }: { t: T; locale: Locale; cheque: number; act: "give_back" | "cancel"; label: string; confirm: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(chequeAction, {});
  return (
    <form action={action} className="flex flex-col gap-1" onSubmit={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="cheque" value={cheque} />
      <input type="hidden" name="action" value={act} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : label}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function BounceForm({ t, locale, cheque, today, fee }: { t: T; locale: Locale; cheque: number; today: string; fee: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(chequeAction, {});
  const k = t.cheques;
  const v = { date: today, reason: "", fee: fee ? String(fee) : "", ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3" onSubmit={(e) => { if (!window.confirm(k.bounceConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="cheque" value={cheque} />
      <input type="hidden" name="action" value="bounce" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.bouncedOn}><input name="date" type="date" required max={today} dir="ltr" defaultValue={v.date} className={inputClass} /></Field>
        <Field label={k.reason}><input name="reason" maxLength={200} defaultValue={v.reason} placeholder={k.reasonHint} className={inputClass} /></Field>
        <Field label={k.fee} help={k.feeHelp}><input name="fee" inputMode="decimal" dir="ltr" defaultValue={v.fee} className={inputClass} /></Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : k.markBounced}</Button>
    </form>
  );
}

export function SettleForm({ t, locale, cheque }: { t: T; locale: Locale; cheque: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(chequeAction, {});
  const k = t.cheques;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="cheque" value={cheque} />
      <input type="hidden" name="action" value="settle" />
      <Field label={k.settleNote}><input name="note" required maxLength={200} defaultValue={state.values?.note ?? ""} placeholder={k.settleHint} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : k.settle}</Button>
    </form>
  );
}

export function PlanForm({ t, locale, partner, year, frequency, note, settings, back }: {
  t: T; locale: Locale; partner: number; year: number; frequency: PlanFrequency; note: string; settings: PlanSettings; back: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(savePlan, {});
  const k = t.plans;
  const v = { frequency, note, ...state.values };
  const off = (n: number) => (n ? ` (−${n}%)` : "");
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="partner" value={partner} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="back" value={back} />
      <Field label={k.frequency}>
        <select key={v.frequency} name="frequency" defaultValue={v.frequency} className={inputClass}>
          <option value="monthly">{k.frequencies.monthly}</option>
          <option value="quarterly">{k.frequencies.quarterly}{off(settings.quarter_discount)}</option>
          <option value="yearly">{k.frequencies.yearly}{off(settings.year_discount)}</option>
        </select>
      </Field>
      <Field label={k.note} help={k.noteHelp}><input name="note" maxLength={200} defaultValue={v.note} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
    </form>
  );
}

export function PlanSettingsForm({ t, locale, settings, manager }: { t: T; locale: Locale; settings: PlanSettings; manager: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(savePlanSettings, {});
  const k = t.plans;
  const v = { quarter_discount: String(settings.quarter_discount), year_discount: String(settings.year_discount), bounce_fee: String(settings.bounce_fee), ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.quarterDiscount}><input name="quarter_discount" inputMode="decimal" dir="ltr" disabled={!manager} defaultValue={v.quarter_discount} className={inputClass} /></Field>
        <Field label={k.yearDiscount}><input name="year_discount" inputMode="decimal" dir="ltr" disabled={!manager} defaultValue={v.year_discount} className={inputClass} /></Field>
        <Field label={k.bounceFee} help={k.bounceFeeHelp}><input name="bounce_fee" inputMode="decimal" dir="ltr" disabled={!manager} defaultValue={v.bounce_fee} className={inputClass} /></Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      {manager && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
    </form>
  );
}
