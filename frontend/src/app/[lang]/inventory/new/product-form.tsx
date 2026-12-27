"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { BarcodeInput } from "@/components/barcode-scan";
import { PhotoInput } from "@/components/photo-input";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { VAT_RATES } from "@/lib/format";
import { createProduct, lookupBarcode, type BarcodeAnswer, type ProductFormState } from "./actions";

export function ProductForm({ t, scan, locale, shelves, defaultVat }: { t: Dictionary["stock"]; scan: Dictionary["scan"]; locale: Locale; shelves: string[]; defaultVat: number }) {
  const [state, action, pending] = useActionState<ProductFormState, FormData>(createProduct, {});
  const known = t.errors as Record<string, string>;
  const error = state.error ? (known[state.error] ?? `${t.errors.generic} ${state.error}`) : null;
  const number = { type: "number", min: 0, step: "any", dir: "ltr" as const, className: inputClass };
  const [tracking, setTracking] = useState<"none" | "lot" | "serial">("none");
  const [vat, setVat] = useState(defaultVat);
  const [useExpiry, setUseExpiry] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [answer, setAnswer] = useState<BarcodeAnswer | { kind: "searching" } | null>(null);
  const asked = useRef(""), filled = useRef("");
  const barcodeRead = async (code: string) => {
    asked.current = code;
    // The name filled for the barcode before is not this one's.
    setName((now) => (now === filled.current ? "" : now));
    if (!code) return setAnswer(null);
    setAnswer({ kind: "searching" });
    const found = await lookupBarcode(locale, code).catch(() => ({ kind: "failed" }) as const);
    if (asked.current !== code) return; // another barcode was read since
    setAnswer(found);
    // Never over what the person has typed: only an empty name, or the one filled for the barcode before.
    if (found.kind === "found" && found.name) setName((now) => { if (now.trim() && now !== filled.current) return now; filled.current = found.name; return found.name; });
  };
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <Card className="xl:col-span-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Field label={t.barcode} help={t.lookup.help}><BarcodeInput t={scan} name="barcode" onCode={barcodeRead} /></Field>
            {answer && <Answer t={t.lookup} answer={answer} locale={locale} name={name} onUse={setName} photo={photo} onPhoto={setPhoto} />}
          </div>
          <div className="sm:col-span-2">
            <PhotoInput t={t.photo} src={photo} onPhoto={setPhoto}>
              {photo && <button type="button" onClick={() => setPhoto(null)} className="text-danger-700 hover:underline">{t.photo.remove}</button>}
            </PhotoInput>
            <input type="hidden" name="photo" value={photo ?? ""} />
          </div>
          <div className="sm:col-span-2">
            <Field label={t.name}><input name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} placeholder={t.namePlaceholder} className={inputClass} /></Field>
          </div>
          <Field label={t.code}><input name="code" maxLength={64} dir="ltr" className={inputClass} /></Field>
          <Field label={vat ? t.price : t.columns.price}><input name="price" {...number} defaultValue={0} /></Field>
          <Field label={t.cost}><input name="cost" {...number} defaultValue={0} /></Field>
          <Field label={t.vat}>
            <select name="vat" value={vat} onChange={(e) => setVat(Number(e.target.value))} className={inputClass}>
              {VAT_RATES.map((r) => <option key={r} value={r}>{r === 0 ? t.exempt : `${r * 100}%`}</option>)}
            </select>
          </Field>
          <Field label={t.unit}>
            <select name="uom" className={inputClass}>
              <option value="unit">{t.units.unit}</option>
              <option value="kg">{t.units.kg}</option>
            </select>
          </Field>
          <Field label={t.shelf} help={t.shelfHelp}>
            <input name="shelf" list="shelves" maxLength={64} className={inputClass} />
            <datalist id="shelves">{shelves.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
        </div>
        <fieldset className="mt-6 grid gap-4 border-t border-sand-200 pt-5 sm:grid-cols-2">
          <legend className="sr-only">{t.lots.trackingLabel}</legend>
          <Field label={t.lots.trackingLabel} help={t.lots.trackingHelp}>
            <select name="tracking" value={tracking} onChange={(e) => setTracking(e.target.value as typeof tracking)} className={inputClass}>
              {(["none", "lot", "serial"] as const).map((k) => <option key={k} value={k}>{t.lots.tracking[k]}</option>)}
            </select>
          </Field>
          {tracking !== "none" && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="useExpiry" value="1" checked={useExpiry} onChange={(e) => setUseExpiry(e.target.checked)} />
              {t.lots.useExpiry}
            </label>
          )}
          {tracking !== "none" && useExpiry && (
            <>
              <Field label={t.lots.shelfLife} help={t.lots.shelfLifeHelp}><input name="expiryDays" {...number} step={1} defaultValue={90} /></Field>
              <Field label={t.lots.alertDays} help={t.lots.alertDaysHelp}><input name="alertDays" {...number} step={1} defaultValue={15} /></Field>
            </>
          )}
        </fieldset>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-4">
          <Field label={t.openingQty}><input name="qty" {...number} defaultValue={0} /></Field>
          {tracking !== "none" && (
            <Field label={tracking === "serial" ? t.lots.serial : t.lots.lot} help={t.lots.openingLotHelp}>
              <input name="lot" maxLength={64} dir="ltr" className={inputClass} />
            </Field>
          )}
          {tracking !== "none" && useExpiry && (
            <Field label={t.lots.expiry}><input name="lotExpiry" type="date" dir="ltr" className={inputClass} /></Field>
          )}
          <Field label={t.minQty} help={t.minHelp}><input name="minQty" {...number} defaultValue={0} /></Field>
          {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
          <Button disabled={pending}>{pending ? t.creating : t.create}</Button>
        </div>
      </Card>
    </form>
  );
}

/** What the barcode told us, for the person to check. */
function Answer({ t, answer, locale, name, onUse, photo, onPhoto }: {
  t: Dictionary["stock"]["lookup"]; answer: BarcodeAnswer | { kind: "searching" }; locale: Locale; name: string; onUse: (name: string) => void;
  photo: string | null; onPhoto: (photo: string) => void;
}) {
  const box = "rounded-xl px-3 py-2 text-sm";
  if (answer.kind === "exists") return (
    <p role="alert" className={`${box} bg-warning-100 text-warning-700`}>{t.exists.replace("{name}", answer.name)}{" "}
      <Link href={`/${locale}/inventory/${answer.id}`} className="font-semibold underline">{t.openIt}</Link></p>
  );
  if (answer.kind === "found") {
    const link = <a href={answer.source} target="_blank" rel="noreferrer" className="underline"><bdi>{answer.site}</bdi></a>;
    return (
      <div role="status" className={`${box} flex items-start gap-3 ${answer.name ? "bg-success-100 text-success-700" : "bg-warning-100 text-warning-700"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small picture already in the page */}
        {answer.photo && <img src={answer.photo} alt={t.photoOf} className="size-20 shrink-0 rounded-lg bg-white object-contain" />}
        <div className="flex flex-col items-start gap-1.5">
          {answer.name
            ? <p><span className="font-semibold"><bdi>{answer.name}</bdi></span>{" — "}{t.check}{" "}{link}</p>
            : <p>{t.unnamed}{" "}{link}</p>}
          {answer.name && name !== answer.name && <button type="button" onClick={() => onUse(answer.name)} className="font-semibold underline">{t.use}</button>}
          {answer.photo && photo !== answer.photo && <button type="button" onClick={() => onPhoto(answer.photo!)} className="font-semibold underline">{t.usePhoto}</button>}
        </div>
      </div>
    );
  }
  return <p role="status" className={`${box} bg-sand-100 text-ink-700`}>{t[answer.kind]}</p>;
}
