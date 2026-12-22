"use client";

import { useActionState, useState } from "react";
import { Badge, Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Guardians } from "@/lib/school";
import { GUARDIAN_RELATIONS, PAYERS, type GuardianRelation, type Payer } from "@/lib/school-query";
import { saveGuardians, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
type Person = { name: string; phone: string; email: string; lang: string };

/** A family's guardians and the person its invoices are made out to, with the form to change them. */
export function GuardiansCard({ t, locale, family, person, guardians: g }: {
  t: T; locale: Locale; family: number; person: Person; guardians: Guardians;
}) {
  const [editing, setEditing] = useState(false);
  const k = t.guardians;
  const relation = (r: GuardianRelation | "") => (r ? k.relations[r] : "");
  const line = (p: { name: string; relation?: GuardianRelation | ""; phone: string; email: string; cin: string }, billed: boolean) => (
    <div className="text-sm">
      <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{p.name}</span>
        {p.relation && <span className="text-ink-500">{relation(p.relation)}</span>}
        {billed && <Badge tone="brand">{k.billed}</Badge>}</p>
      <p className="text-ink-500">{[p.phone, p.email, p.cin && `CIN ${p.cin}`].filter(Boolean).map((x) => <bdi key={x} dir="ltr" className="me-3 inline-block">{x}</bdi>)}</p>
    </div>
  );
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{k.title}</h2>
        <button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing} className="text-sm font-semibold text-brand-700 hover:underline">
          {editing ? k.close : k.edit}</button>
      </div>
      {editing ? <GuardiansForm t={t} locale={locale} family={family} person={person} guardians={g} /> : (
        <div className="flex flex-col gap-3">
          {line({ ...person, relation: g.relation, cin: g.cin }, g.payer === "guardian")}
          {g.second.name && line(g.second, g.payer === "second")}
          {g.payer === "other" && line(g.other, true)}
        </div>
      )}
    </Card>
  );
}

function GuardiansForm({ t, locale, family, person, guardians: g }: {
  t: T; locale: Locale; family: number; person: Person; guardians: Guardians;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveGuardians, {});
  const k = t.guardians;
  const f = t.form;
  const v: Record<string, string> = {
    name: person.name, phone: person.phone, email: person.email, language: person.lang.slice(0, 2), relation: g.relation, cin: g.cin,
    second_name: g.second.name, second_relation: g.second.relation, second_phone: g.second.phone, second_email: g.second.email, second_cin: g.second.cin,
    other_name: g.other.name, other_phone: g.other.phone, other_email: g.other.email, other_cin: g.other.cin, payer_address: g.payer_address,
    ...state.values,
  };
  const [payer, setPayer] = useState<Payer>(g.payer);
  const input = (name: string, label: string, type = "text", max = 128) => (
    <Field label={label}><input name={name} type={type} dir={type === "text" && !name.endsWith("cin") ? undefined : "ltr"} maxLength={max} defaultValue={v[name]} className={inputClass} /></Field>
  );
  const relation = (name: string) => (
    <Field label={k.relation}>
      <select key={`${name}-${v[name]}`} name={name} defaultValue={v[name]} className={inputClass}>
        <option value="">—</option>
        {GUARDIAN_RELATIONS.map((r) => <option key={r} value={r}>{k.relations[r]}</option>)}
      </select>
    </Field>
  );
  const people = (prefix: string) => (
    <>{input(`${prefix}phone`, f.phone, "tel", 32)}{input(`${prefix}email`, f.email, "email")}{input(`${prefix}cin`, k.cin, "text", 32)}</>
  );
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="family" value={family} />
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">{k.first}</legend>
        {input("name", k.fullName)}{relation("relation")}{people("")}
        <Field label={f.language} help={f.languageHelp}>
          <select key={`language-${v.language}`} name="language" defaultValue={v.language} className={inputClass}>
            <option value="ar">العربية</option><option value="fr">Français</option><option value="en">English</option>
          </select>
        </Field>
      </fieldset>
      <fieldset className="border-t border-sand-100 pt-4">
        <legend className="float-start mb-3 w-full text-sm font-semibold">{k.second} <span className="font-normal text-ink-500">({k.optional})</span></legend>
        <div className="clear-both grid gap-4 md:grid-cols-2">{input("second_name", k.fullName)}{relation("second_relation")}{people("second_")}</div>
      </fieldset>
      <fieldset className="flex flex-col gap-4 border-t border-sand-100 pt-4">
        <legend className="float-start text-sm font-semibold">{k.payerTitle}</legend>
        <p className="text-xs text-ink-500">{k.payerHelp}</p>
        {/* Buttons, not radios: React resets a form's radios after a refused save, and the choice would be lost. */}
        <input type="hidden" name="payer" value={payer} />
        <div role="group" aria-label={k.payerTitle} className="flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {PAYERS.map((p) => (
            <button key={p} type="button" onClick={() => setPayer(p)} aria-pressed={payer === p}
              className={`rounded-lg px-3 py-1 ${payer === p ? "bg-white font-semibold shadow-sm" : "text-ink-500"}`}>{k.payers[p]}</button>
          ))}
        </div>
        {payer !== "guardian" && (
          <div className="grid gap-4 md:grid-cols-2">
            {payer === "other" && <>{input("other_name", k.fullName)}{people("other_")}</>}
            <div className="md:col-span-2">{input("payer_address", k.address, "text", 200)}</div>
          </div>
        )}
      </fieldset>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? f.working : t.setup.save}</Button>
    </form>
  );
}
