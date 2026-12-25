"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { createStudent, searchFamilies, updateStudent, type FamilyHit, type SchoolFormState } from "../actions";
import { GUARDIAN_RELATIONS } from "@/lib/school-query";
import { ErrorNote } from "../error-note";

type ClassChoice = { id: number; name: string; level_name: string };
type Initial = {
  id: number; name: string; name_latin: string; massar_code: string; birth_date: string | null; gender: string; class_id: number | null;
  enrolment_date: string; transport: boolean; canteen: boolean; scholarship: number; note: string; guardian: { id: number; name: string; phone: string };
};

/** A pupil's file: identity, Massar code, class, options and the family billed. */
export function StudentForm({ t, locale, classes, initial, family }: {
  t: Dictionary["school"]; locale: Locale; classes: ClassChoice[]; initial?: Initial; family?: FamilyHit | null;
}) {
  const f = t.form;
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(initial ? updateStudent : createStudent, {});
  const v = state.values ?? {};
  const val = (name: string, fallback: string) => v[name] ?? fallback;
  const [guardian, setGuardian] = useState<FamilyHit | null>(initial ? { id: initial.guardian.id, name: initial.guardian.name, phone: initial.guardian.phone, children: "" } : family ?? null);
  const [newFamily, setNewFamily] = useState(!initial && !family);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<FamilyHit[]>([]);
  const request = useRef(0);
  const listId = useId();
  useEffect(() => {
    if (query.trim().length < 2) return;
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const found = await searchFamilies(locale, query);
      if (id === request.current) setHits(found);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, locale]);
  const checked = (name: "transport" | "canteen") => (state.values ? v[name] === "1" : Boolean(initial?.[name]));
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      {initial && <input type="hidden" name="student" value={initial.id} />}
      {!newFamily && <input type="hidden" name="guardian_id" value={guardian?.id ?? ""} />}
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <h2 className="mb-4 font-semibold">{f.pupil}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={f.name}><input name="name" required maxLength={128} defaultValue={val("name", initial?.name ?? "")} className={inputClass} /></Field>
            <Field label={f.nameLatin} help={f.nameLatinHelp}><input name="name_latin" dir="ltr" maxLength={128} defaultValue={val("name_latin", initial?.name_latin ?? "")} className={inputClass} /></Field>
            <Field label={f.massar} help={f.massarHelp}><input name="massar_code" dir="ltr" maxLength={20} defaultValue={val("massar_code", initial?.massar_code ?? "")} placeholder="G134567890" className={`${inputClass} font-mono uppercase`} /></Field>
            <Field label={f.birthDate}><input name="birth_date" type="date" dir="ltr" defaultValue={val("birth_date", initial?.birth_date ?? "")} className={inputClass} /></Field>
            <Field label={f.gender}>
              <select name="gender" defaultValue={val("gender", initial?.gender ?? "")} className={inputClass}>
                <option value="">—</option><option value="female">{f.girl}</option><option value="male">{f.boy}</option>
              </select>
            </Field>
            <Field label={f.class}>
              <select name="class_id" defaultValue={val("class_id", String(initial?.class_id ?? ""))} className={inputClass}>
                <option value="">{f.noClass}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
              </select>
            </Field>
            <Field label={f.enrolment}><input name="enrolment_date" type="date" dir="ltr" defaultValue={val("enrolment_date", initial?.enrolment_date ?? new Date().toISOString().slice(0, 10))} className={inputClass} /></Field>
            <Field label={f.scholarship} help={f.scholarshipHelp}><input name="scholarship" inputMode="decimal" dir="ltr" defaultValue={val("scholarship", initial?.scholarship ? String(initial.scholarship) : "")} placeholder="0" className={inputClass} /></Field>
            <div className="flex flex-wrap gap-6 md:col-span-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="transport" value="1" defaultChecked={checked("transport")} className="size-4 accent-brand-600" />{f.transport}</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="canteen" value="1" defaultChecked={checked("canteen")} className="size-4 accent-brand-600" />{f.canteen}</label>
            </div>
            <div className="md:col-span-2"><Field label={f.note} help={f.noteHelp}><textarea name="note" rows={2} maxLength={500} defaultValue={val("note", initial?.note ?? "")} className={inputClass} /></Field></div>
          </div>
        </Card>
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{f.family}</h2>
            {!initial && (
              <div className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
                {([[false, f.existingFamily], [true, f.newFamily]] as const).map(([isNew, label]) => (
                  <button key={label} type="button" onClick={() => setNewFamily(isNew)} aria-pressed={newFamily === isNew}
                    className={`rounded-lg px-3 py-1 ${newFamily === isNew ? "bg-white font-semibold shadow-sm" : "text-ink-500"}`}>{label}</button>
                ))}
              </div>
            )}
          </div>
          {newFamily ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={f.guardianName}><input name="guardian_name" maxLength={128} defaultValue={v.guardian_name ?? ""} className={inputClass} /></Field>
              <Field label={t.guardians.relation}>
                <select key={`r${v.guardian_relation ?? ""}`} name="guardian_relation" defaultValue={v.guardian_relation ?? ""} className={inputClass}>
                  <option value="">—</option>
                  {GUARDIAN_RELATIONS.map((r) => <option key={r} value={r}>{t.guardians.relations[r]}</option>)}
                </select>
              </Field>
              <Field label={t.guardians.cin}><input name="guardian_cin" dir="ltr" maxLength={32} defaultValue={v.guardian_cin ?? ""} className={inputClass} /></Field>
              <Field label={f.phone}><input name="guardian_phone" type="tel" dir="ltr" maxLength={32} defaultValue={v.guardian_phone ?? ""} placeholder="06 61 00 00 00" className={inputClass} /></Field>
              <Field label={f.email}><input name="guardian_email" type="email" dir="ltr" maxLength={128} defaultValue={v.guardian_email ?? ""} className={inputClass} /></Field>
              <Field label={f.language} help={f.languageHelp}>
                <select name="guardian_lang" defaultValue={v.guardian_lang ?? locale} className={inputClass}>
                  <option value="ar">العربية</option><option value="fr">Français</option><option value="en">English</option>
                </select>
              </Field>
              <p className="text-xs text-ink-500 md:col-span-2">{t.guardians.later}</p>
            </div>
          ) : guardian ? (
            <span className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5 text-sm">
              <span><span className="font-medium">{guardian.name}</span>{guardian.phone && <span className="text-xs text-ink-500"> · <bdi dir="ltr">{guardian.phone}</bdi></span>}
                {guardian.children && <span className="block text-xs text-ink-500">{guardian.children}</span>}</span>
              <button type="button" onClick={() => { setGuardian(null); setQuery(""); setHits([]); }} className="text-xs text-danger-700 hover:underline">{f.change}</button>
            </span>
          ) : (
            <span className="relative block">
              <input value={query} onChange={(e) => { setQuery(e.target.value); if (e.target.value.trim().length < 2) setHits([]); }}
                placeholder={f.familySearch} aria-label={f.familySearch} className={inputClass} role="combobox" aria-controls={listId} aria-expanded={hits.length > 0} />
              {hits.length > 0 && (
                <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full rounded-xl bg-white p-1 shadow-lg ring-1 ring-sand-200">
                  {hits.map((h) => (
                    <li key={h.id} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); setGuardian(h); setHits([]); }}
                      className="cursor-pointer rounded-lg px-3 py-2 text-sm hover:bg-sand-100">
                      {h.name}<span className="ms-2 text-xs text-ink-500">{h.children}</span>
                    </li>
                  ))}
                </ul>
              )}
            </span>
          )}
        </Card>
      </div>
      <Card className="h-fit">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-500">{initial ? f.editHelp : f.help}</p>
          <ErrorNote t={t} error={state.error} />
          <Button disabled={pending}>{pending ? f.working : initial ? f.save : f.create}</Button>
        </div>
      </Card>
    </form>
  );
}
