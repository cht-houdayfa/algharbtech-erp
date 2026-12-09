"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatQty } from "@/lib/format";
import type { OperationKind } from "@/lib/operations-query";
import { parseQty, remaining } from "@/lib/operations-query";
import { cancelOperation, makeCreditNote, returnOperation, validateOperation, type OperationActionState } from "./actions";

type T = Dictionary["operations"];
type Line = { move_id: number; product: string; uom: string; ordered: number; available: number; tracked: boolean };

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const sp = useSearchParams();
  const done = sp.get("done");
  const texts = t.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  const backorder = sp.get("backorder");
  return (
    <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">
      {texts[done]}{backorder && ` ${t.backorderCreated.replace("{name}", backorder)}`}
    </p>
  );
}

/** Quantities really received or delivered, line by line; the rest to a backorder or dropped. */
export function ValidateForm({ t, locale, id, kind, lines }: { t: T; locale: Locale; id: number; kind: OperationKind; lines: Line[] }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(validateOperation, {});
  const [qty, setQty] = useState<Record<number, string>>(() =>
    Object.fromEntries(lines.map((l) => [l.move_id, state.values?.[`qty_${l.move_id}`] ?? String(l.ordered)])));
  const [backorder, setBackorder] = useState(state.values?.backorder !== "0");
  const typed = Object.fromEntries(lines.map((l) => [String(l.move_id), parseQty(qty[l.move_id]) ?? 0]));
  const rest = remaining(lines, typed);
  const k = t.kinds[kind];
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="moves" value={lines.map((l) => l.move_id).join(",")} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
              <th className="py-2 pe-4 text-end font-medium">{t.expected}</th>
              {kind === "outgoing" && <th className="py-2 pe-4 text-end font-medium">{t.onHand}</th>}
              <th className="py-2 text-end font-medium">{k.qtyNow}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const invalid = parseQty(qty[l.move_id]) === null || state.move === l.move_id;
              const short = kind === "outgoing" && (parseQty(qty[l.move_id]) ?? 0) > l.available;
              return (
                <tr key={l.move_id} className="border-b border-sand-100 last:border-0">
                  <td className="py-3 pe-4">
                    {l.product}
                    {l.tracked && <span className="block text-xs text-warning-700">{t.tracked}</span>}
                  </td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatQty(l.ordered, locale)} {l.uom}</bdi></td>
                  {kind === "outgoing" && (
                    <td className={`py-3 pe-4 text-end tabular-nums ${l.available < l.ordered ? "text-danger-700" : ""}`}>{formatQty(l.available, locale)}</td>
                  )}
                  <td className="py-3 text-end">
                    <input name={`qty_${l.move_id}`} inputMode="decimal" dir="ltr" value={qty[l.move_id]} aria-label={`${k.qtyNow} ${l.product}`}
                      aria-invalid={invalid} disabled={l.tracked}
                      onChange={(e) => setQty((q) => ({ ...q, [l.move_id]: e.target.value }))}
                      className="w-28 rounded-xl bg-white px-3 py-2 text-end tabular-nums ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500 aria-[invalid=true]:ring-danger-700" />
                    {short && <span className="mt-1 block text-xs text-danger-700">{t.belowZero}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rest > 0 && (
        <fieldset className="flex flex-col gap-2 rounded-xl bg-sand-50 p-3 text-sm">
          <legend className="sr-only">{t.restTitle}</legend>
          <p className="font-medium">{t.rest.replace("{qty}", formatQty(rest, locale))}</p>
          <label className="flex items-center gap-2">
            <input type="radio" name="backorder" value="1" checked={backorder} onChange={() => setBackorder(true)} />
            {k.keepRest}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="backorder" value="0" checked={!backorder} onChange={() => setBackorder(false)} />
            {k.dropRest}
          </label>
        </fieldset>
      )}
      {rest === 0 && <input type="hidden" name="backorder" value="1" />}
      <ErrorText t={t} error={state.error} />
      <div>
        <Button disabled={pending}>{pending ? t.working : rest > 0 ? k.validatePartial : k.validateAll}</Button>
      </div>
    </form>
  );
}

export function CancelButton({ t, locale, id, label }: { t: T; locale: Locale; id: number; label: string }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(cancelOperation, {});
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (!window.confirm(t.cancelConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant="secondary" disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

type ReturnLine = { move_id: number; product: string; uom: string; done: number; returnable: number; tracked: boolean };

/** Goods sent back: to the supplier from a receipt, or from the customer on a delivery. Validated at once. */
export function ReturnForm({ t, locale, id, kind, lines }: { t: T; locale: Locale; id: number; kind: OperationKind; lines: ReturnLine[] }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(returnOperation, {});
  const [open, setOpen] = useState(Boolean(state.error));
  const k = t.kinds[kind];
  const rows = lines.filter((l) => l.returnable > 0);
  if (!open) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-ink-500">{k.returnHelp}</p>
        <div><Button variant="secondary" type="button" onClick={() => setOpen(true)}>{k.returnOpen}</Button></div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="moves" value={rows.map((l) => `${l.move_id}:${l.returnable}`).join(",")} />
      <p className="text-xs text-ink-500">{k.returnHelp}</p>
      <table className="w-full text-sm">
        <thead className="text-ink-500">
          <tr className="border-b border-sand-200">
            <th className="py-2 pe-3 text-start font-medium">{t.product}</th>
            <th className="py-2 pe-3 text-end font-medium">{t.returnable}</th>
            <th className="py-2 text-end font-medium">{t.qtyReturn}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.move_id} className="border-b border-sand-100 last:border-0">
              <td className="py-2 pe-3">
                {l.product}
                {l.tracked && <span className="block text-xs text-warning-700">{t.tracked}</span>}
              </td>
              <td className="py-2 pe-3 text-end tabular-nums"><bdi>{formatQty(l.returnable, locale)} {l.uom}</bdi></td>
              <td className="py-2 text-end">
                <input name={`qty_${l.move_id}`} inputMode="decimal" dir="ltr" defaultValue={state.values?.[`ret_${l.move_id}`] ?? ""}
                  placeholder="0" aria-label={`${t.qtyReturn} ${l.product}`} aria-invalid={state.move === l.move_id} disabled={l.tracked}
                  className="w-24 rounded-xl bg-white px-3 py-2 text-end tabular-nums ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500 aria-[invalid=true]:ring-danger-700" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t.reason}</span>
        <input name="reason" maxLength={500} defaultValue={state.values?.reason ?? ""} placeholder={t.reasonPlaceholder}
          className="rounded-xl bg-white px-3 py-2 ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500" />
      </label>
      <ErrorText t={t} error={state.error} />
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? t.working : k.returnSubmit}</Button>
        <Button variant="secondary" type="button" onClick={() => setOpen(false)}>{t.close}</Button>
      </div>
    </form>
  );
}

/** Draft credit note of a validated return, at the order's prices and taxes. */
export function CreditNoteButton({ t, locale, id, kind }: { t: T; locale: Locale; id: number; kind: OperationKind }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(makeCreditNote, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <Button disabled={pending}>{pending ? t.working : t.creditNoteButton}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
