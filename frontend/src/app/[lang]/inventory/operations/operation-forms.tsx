"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatQty } from "@/lib/format";
import type { AvailableLot, LotLine, Tracking } from "@/lib/operations";
import type { OperationKind } from "@/lib/operations-query";
import { fefo, parseQty, remaining, serialEntries } from "@/lib/operations-query";
import { cancelOperation, makeCreditNote, returnOperation, validateOperation, type OperationActionState } from "./actions";

type T = Dictionary["operations"];
type Line = {
  move_id: number; product: string; uom: string; ordered: number; available: number; tracked: boolean;
  tracking: Tracking; use_expiry: boolean; available_lots: AvailableLot[];
};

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

type LotRow = { name: string; qty: string; expiry: string };

/** Lots of one tracked line: typed on receipts (lot rows or serial numbers), picked from stock on deliveries. */
function LotEditor({ t, locale, kind, line, rows, setRows, serials, setSerials, picks, setPicks }: {
  t: T; locale: Locale; kind: OperationKind; line: Line;
  rows: LotRow[]; setRows: (r: LotRow[]) => void;
  serials: { text: string; expiry: string }; setSerials: (v: { text: string; expiry: string }) => void;
  picks: Record<number, string>; setPicks: (p: Record<number, string>) => void;
}) {
  const field = "rounded-xl bg-white px-3 py-2 ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500";
  if (kind !== "incoming") {
    if (!line.available_lots.length) return <p className="text-xs text-danger-700">{t.lots.noneInStock}</p>;
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-ink-500">{t.lots.pickHelp}</p>
        {line.available_lots.map((l) => (
          <div key={l.lot_id} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="min-w-28 font-medium"><bdi dir="ltr">{l.name}</bdi></span>
            <span className="min-w-32 text-xs text-ink-500">
              {l.expiry ? `${t.lots.expiry} ${formatDate(l.expiry.slice(0, 10), locale)}` : t.lots.noExpiry}
              {l.expired && <span className="ms-2 font-semibold text-danger-700">{t.lots.expired}</span>}
            </span>
            <span className="text-xs tabular-nums text-ink-500"><bdi>{t.lots.inStock.replace("{qty}", formatQty(l.qty, locale))}</bdi></span>
            <input inputMode="decimal" dir="ltr" value={picks[l.lot_id] ?? ""} disabled={l.expired} placeholder="0"
              aria-label={`${t.lots.take} ${l.name}`} onChange={(e) => setPicks({ ...picks, [l.lot_id]: e.target.value })}
              className={`${field} ms-auto w-24 text-end tabular-nums disabled:bg-sand-100`} />
          </div>
        ))}
      </div>
    );
  }
  if (line.tracking === "serial") {
    return (
      <div className="flex flex-wrap items-start gap-3">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs text-ink-500">
          {t.lots.serialsHelp}
          <textarea rows={3} dir="ltr" value={serials.text} onChange={(e) => setSerials({ ...serials, text: e.target.value })}
            placeholder={"SN-0001\nSN-0002"} className={`${field} text-sm text-ink-900`} />
        </label>
        {line.use_expiry && (
          <label className="flex flex-col gap-1 text-xs text-ink-500">
            {t.lots.expiry}
            <input type="date" dir="ltr" value={serials.expiry} onChange={(e) => setSerials({ ...serials, expiry: e.target.value })} className={`${field} text-sm text-ink-900`} />
          </label>
        )}
      </div>
    );
  }
  const update = (i: number, patch: Partial<LotRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-ink-500">
            {t.lots.lot}
            <input dir="ltr" value={r.name} maxLength={64} onChange={(e) => update(i, { name: e.target.value })} className={`${field} w-40 text-sm text-ink-900`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-500">
            {t.lots.qty}
            <input inputMode="decimal" dir="ltr" value={r.qty} onChange={(e) => update(i, { qty: e.target.value })} className={`${field} w-24 text-end text-sm tabular-nums text-ink-900`} />
          </label>
          {line.use_expiry && (
            <label className="flex flex-col gap-1 text-xs text-ink-500">
              {t.lots.expiry}
              <input type="date" dir="ltr" value={r.expiry} onChange={(e) => update(i, { expiry: e.target.value })} className={`${field} text-sm text-ink-900`} />
            </label>
          )}
          {rows.length > 1 && (
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="pb-2 text-xs text-danger-700 hover:underline">{t.lots.remove}</button>
          )}
        </div>
      ))}
      <div><button type="button" onClick={() => setRows([...rows, { name: "", qty: "", expiry: "" }])} className="text-xs font-semibold text-brand-700 hover:underline">{t.lots.add}</button></div>
    </div>
  );
}

/** Quantities really received or delivered, line by line; the rest to a backorder or dropped. */
export function ValidateForm({ t, locale, id, kind, lines }: { t: T; locale: Locale; id: number; kind: OperationKind; lines: Line[] }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(validateOperation, {});
  const tracked = lines.filter((l) => l.tracking !== "none");
  const [qty, setQty] = useState<Record<number, string>>(() =>
    Object.fromEntries(lines.map((l) => [l.move_id, state.values?.[`qty_${l.move_id}`] ?? String(l.ordered)])));
  const [lotRows, setLotRows] = useState<Record<number, LotRow[]>>(() =>
    Object.fromEntries(tracked.map((l) => [l.move_id, [{ name: "", qty: String(l.ordered), expiry: "" }]])));
  const [serials, setSerials] = useState<Record<number, { text: string; expiry: string }>>(() =>
    Object.fromEntries(tracked.map((l) => [l.move_id, { text: "", expiry: "" }])));
  const [picks, setPicks] = useState<Record<number, Record<number, string>>>(() =>
    Object.fromEntries(tracked.map((l) => [l.move_id, Object.fromEntries(
      Object.entries(fefo(l.available_lots, l.ordered)).map(([lot, q]) => [lot, String(q)]))])));
  const [backorder, setBackorder] = useState(state.values?.backorder !== "0");
  const entries = (l: Line) => {
    if (kind !== "incoming") {
      return Object.entries(picks[l.move_id] ?? {}).map(([lot, q]) => ({ lot_id: Number(lot), qty: parseQty(q) ?? 0 })).filter((e) => e.qty > 0);
    }
    if (l.tracking === "serial") return serialEntries(serials[l.move_id]?.text ?? "", serials[l.move_id]?.expiry ?? "");
    return (lotRows[l.move_id] ?? []).map((r) => ({ name: r.name.trim(), qty: parseQty(r.qty) ?? 0, expiry: r.expiry }))
      .filter((e) => e.qty > 0 || e.name);
  };
  const lotsJson = JSON.stringify(Object.fromEntries(tracked.map((l) => [l.move_id, entries(l)])));
  const lineQty = (l: Line) => (l.tracking === "none" ? parseQty(qty[l.move_id]) ?? 0 : entries(l).reduce((n, e) => n + e.qty, 0));
  const typed = Object.fromEntries(lines.map((l) => [String(l.move_id), lineQty(l)]));
  const rest = remaining(lines, typed);
  const k = t.kinds[kind];
  const fromStock = kind !== "incoming";
  const cols = fromStock ? 4 : 3;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="moves" value={lines.map((l) => l.move_id).join(",")} />
      <input type="hidden" name="tracked" value={tracked.map((l) => l.move_id).join(",")} />
      <input type="hidden" name="lots" value={lotsJson} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
              <th className="py-2 pe-4 text-end font-medium">{t.expected}</th>
              {fromStock && <th className="py-2 pe-4 text-end font-medium">{t.onHand}</th>}
              <th className="py-2 text-end font-medium">{k.qtyNow}</th>
            </tr>
          </thead>
          {lines.map((l) => {
            const isTracked = l.tracking !== "none";
            const invalid = (!isTracked && parseQty(qty[l.move_id]) === null) || state.move === l.move_id;
            const short = fromStock && !isTracked && (parseQty(qty[l.move_id]) ?? 0) > l.available;
            return (
              <tbody key={l.move_id} className="border-b border-sand-100 last:border-0">
                <tr>
                  <td className="py-3 pe-4">
                    {l.product}
                    {isTracked && <span className="block text-xs text-ink-500">{t.lots.tracking[l.tracking]}</span>}
                  </td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatQty(l.ordered, locale)} {l.uom}</bdi></td>
                  {fromStock && (
                    <td className={`py-3 pe-4 text-end tabular-nums ${l.available < l.ordered ? "text-danger-700" : ""}`}>{formatQty(l.available, locale)}</td>
                  )}
                  <td className="py-3 text-end">
                    {isTracked ? (
                      <span className={`font-semibold tabular-nums ${state.move === l.move_id ? "text-danger-700" : ""}`}>{formatQty(lineQty(l), locale)}</span>
                    ) : (
                      <>
                        <input name={`qty_${l.move_id}`} inputMode="decimal" dir="ltr" value={qty[l.move_id]} aria-label={`${k.qtyNow} ${l.product}`}
                          aria-invalid={invalid}
                          onChange={(e) => setQty((q) => ({ ...q, [l.move_id]: e.target.value }))}
                          className="w-28 rounded-xl bg-white px-3 py-2 text-end tabular-nums ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500 aria-[invalid=true]:ring-danger-700" />
                        {short && <span className="mt-1 block text-xs text-danger-700">{t.belowZero}</span>}
                      </>
                    )}
                  </td>
                </tr>
                {isTracked && (
                  <tr>
                    <td colSpan={cols} className="pb-4">
                      <div className="rounded-xl bg-sand-50 p-3">
                        <LotEditor t={t} locale={locale} kind={kind} line={l}
                          rows={lotRows[l.move_id] ?? []} setRows={(r) => setLotRows((all) => ({ ...all, [l.move_id]: r }))}
                          serials={serials[l.move_id] ?? { text: "", expiry: "" }} setSerials={(v) => setSerials((all) => ({ ...all, [l.move_id]: v }))}
                          picks={picks[l.move_id] ?? {}} setPicks={(p) => setPicks((all) => ({ ...all, [l.move_id]: p }))} />
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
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

type ReturnLine = { move_id: number; product: string; uom: string; done: number; returnable: number; tracking: Tracking; returnable_lots: LotLine[] };

/** Goods sent back: to the supplier from a receipt, or from the customer on a delivery. Validated at once. */
export function ReturnForm({ t, locale, id, kind, lines }: { t: T; locale: Locale; id: number; kind: OperationKind; lines: ReturnLine[] }) {
  const [state, action, pending] = useActionState<OperationActionState, FormData>(returnOperation, {});
  const [open, setOpen] = useState(Boolean(state.error));
  const k = t.kinds[kind];
  const rows = lines.filter((l) => l.returnable > 0 && l.tracking === "none");
  const lotRows = lines.filter((l) => l.returnable > 0 && l.tracking !== "none")
    .flatMap((l) => l.returnable_lots.map((lot) => ({ line: l, lot })));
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
      <input type="hidden" name="lotlines" value={lotRows.map(({ line, lot }) => `${line.move_id}:${lot.lot_id}:${lot.qty}`).join(",")} />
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
              <td className="py-2 pe-3">{l.product}</td>
              <td className="py-2 pe-3 text-end tabular-nums"><bdi>{formatQty(l.returnable, locale)} {l.uom}</bdi></td>
              <td className="py-2 text-end">
                <input name={`qty_${l.move_id}`} inputMode="decimal" dir="ltr" defaultValue={state.values?.[`ret_${l.move_id}`] ?? ""}
                  placeholder="0" aria-label={`${t.qtyReturn} ${l.product}`} aria-invalid={state.move === l.move_id}
                  className="w-24 rounded-xl bg-white px-3 py-2 text-end tabular-nums ring-1 ring-sand-200 focus:outline-none focus:ring-2 focus:ring-brand-500 aria-[invalid=true]:ring-danger-700" />
              </td>
            </tr>
          ))}
          {lotRows.map(({ line: l, lot }) => (
            <tr key={`${l.move_id}-${lot.lot_id}`} className="border-b border-sand-100 last:border-0">
              <td className="py-2 pe-3">
                {l.product}
                <span className="block text-xs text-ink-500">{t.lots.tracking[l.tracking]} <bdi dir="ltr" className="font-semibold">{lot.name}</bdi></span>
              </td>
              <td className="py-2 pe-3 text-end tabular-nums"><bdi>{formatQty(lot.qty, locale)} {l.uom}</bdi></td>
              <td className="py-2 text-end">
                <input name={`lot_${l.move_id}_${lot.lot_id}`} inputMode="decimal" dir="ltr" defaultValue={state.values?.[`lot_${l.move_id}_${lot.lot_id}`] ?? ""}
                  placeholder="0" aria-label={`${t.qtyReturn} ${l.product} ${lot.name}`} aria-invalid={state.move === l.move_id}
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
