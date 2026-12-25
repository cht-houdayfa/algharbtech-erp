"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { acceptAdmission, decideAdmission, saveAdmissionSettings, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** The director opens the online form for a school year and writes the note shown to families. */
export function AdmissionSettingsForm({ t, locale, years, yearId, note, cndp, hosting, countries }: {
  t: T; locale: Locale; years: { id: number; name: string }[]; yearId: number | null; note: string;
  cndp: string; hosting: string; countries: { code: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAdmissionSettings, {});
  const v = state.values ?? {};
  const k = t.admissions;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <Field label={k.openFor} help={k.openForHelp}>
        <select key={`y${v.year_id ?? ""}`} name="year_id" defaultValue={v.year_id ?? (yearId ? String(yearId) : "")} className={inputClass}>
          <option value="">{k.closedOption}</option>
          {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
        </select>
      </Field>
      <Field label={k.note} help={k.noteHelp}>
        <textarea name="note" dir="auto" rows={3} maxLength={2000} defaultValue={v.note ?? note} className={inputClass} />
      </Field>
      <Field label={k.hosting} help={k.hostingHelp}>
        <select key={`h${v.hosting ?? ""}`} name="hosting" defaultValue={v.hosting ?? hosting} className={inputClass}>
          <option value="">—</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </Field>
      <Field label={k.cndp} help={k.cndpHelp}>
        <input name="cndp_number" dir="ltr" maxLength={60} defaultValue={v.cndp_number ?? cndp} className={inputClass} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
    </form>
  );
}

/** Enrols the child: class with free seats, family (the one found by phone or email, or a new one), yearly fees billed. */
export function AcceptForm({ t, locale, application, classes, family, fees, insured, today }: {
  t: T; locale: Locale; application: number; today: string; fees: string | null; insured: boolean;
  classes: { id: number; name: string; free: number | null }[]; family: { id: number; name: string } | null;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(acceptAdmission, {});
  const v = state.values ?? {};
  const k = t.admissions;
  const [bill, setBill] = useState(v.bill !== undefined ? v.bill === "1" : Boolean(fees));
  const firstFree = classes.find((c) => c.free === null || c.free > 0);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="application" value={application} />
      <Field label={t.form.class}>
        <select key={`c${v.class_id ?? ""}`} name="class_id" required defaultValue={v.class_id ?? (firstFree ? String(firstFree.id) : "")} className={inputClass}>
          <option value="" disabled>—</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id} disabled={c.free !== null && c.free <= 0}>
              {c.name} · {c.free === null ? k.noLimit : c.free > 0 ? k.freeSeats.replace("{n}", String(c.free)) : k.full}
            </option>
          ))}
        </select>
      </Field>
      {classes.length === 0 && <p className="text-sm text-warning-700">{k.noClass}</p>}
      <Field label={t.form.family} help={family ? k.familyHelp : k.newFamilyHelp}>
        <select key={`f${v.family ?? ""}`} name="family" defaultValue={v.family ?? (family ? String(family.id) : "new")} className={inputClass}>
          {family && <option value={family.id}>{family.name}</option>}
          <option value="new">{t.form.newFamily}</option>
        </select>
      </Field>
      {fees ? (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="bill" value="1" checked={bill} onChange={(e) => setBill(e.target.checked)} className="size-4 accent-brand-600" />
            {(insured ? k.billInsured : k.bill).replace("{amount}", fees)}
          </label>
          {bill && (
            <Field label={k.invoiceDate}>
              <input name="invoice_date" type="date" dir="ltr" defaultValue={v.invoice_date ?? today} className={inputClass} />
            </Field>
          )}
        </>
      ) : <p className="text-xs text-ink-500">{k.noFee}</p>}
      <ErrorNote t={t} error={state.error} />
      <Button disabled={pending || classes.length === 0}>{pending ? t.form.working : k.accept}</Button>
    </form>
  );
}

/** Puts on the waiting list, refuses (with the reason told to the family), records a withdrawal, or reopens. */
export function DecisionButtons({ t, locale, application, state: appState }: { t: T; locale: Locale; application: number; state: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(decideAdmission, {});
  const [refusing, setRefusing] = useState(false);
  const k = t.admissions;
  const open = ["new", "review", "waitlist"].includes(appState);
  const button = (name: string, label: string, variant: "secondary" | "danger" | "ghost" = "secondary") => (
    <Button name="action" value={name} variant={variant} disabled={pending}>{label}</Button>
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="application" value={application} />
      {open ? (
        <>
          <div className="flex flex-wrap gap-2">
            {appState === "new" && button("review", k.toReview)}
            {appState !== "waitlist" && button("waitlist", k.toWaitlist)}
            {!refusing && <Button type="button" variant="ghost" onClick={() => setRefusing(true)}>{k.refuse}</Button>}
            {button("cancel", k.withdrawn, "ghost")}
          </div>
          {refusing && (
            <div className="flex flex-col gap-3 rounded-xl bg-sand-100 p-3">
              <Field label={k.reason} help={k.reasonHelp}>
                <textarea name="reason" rows={2} maxLength={1000} defaultValue={state.values?.reason} className={inputClass} />
              </Field>
              <div>{button("refuse", k.refuseConfirm, "danger")}</div>
            </div>
          )}
          <p className="text-xs text-ink-500">{k.emailHelp}</p>
        </>
      ) : ["refused", "cancelled"].includes(appState) && <div>{button("reopen", k.reopen)}</div>}
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
