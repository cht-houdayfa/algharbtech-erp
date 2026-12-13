"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Competency, Term } from "@/lib/school";
import { saveCompetency, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

const LANG_DIR = { ar: "rtl", fr: "ltr", en: "ltr" } as const;

/** A competency of a subject's grid (or a new one): short code, term and its name in each language of the school. */
export function CompetencyForm({ t, locale, levelId, subjectId, languages, competency, term }: {
  t: Dictionary["school"]; locale: Locale; levelId: number; subjectId: number; languages: ("ar" | "fr" | "en")[];
  competency?: Competency; term?: Term;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCompetency, {});
  const v = state.values ?? {};
  const k = t.competencies;
  const c = competency;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="level_id" value={levelId} />
      <input type="hidden" name="subject_id" value={subjectId} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <label className="text-xs">
        <span className="mb-1 block text-ink-500">{k.code}</span>
        <input name="code" required maxLength={12} dir="ltr" defaultValue={v.code ?? c?.code ?? ""} className={`${inputClass} w-20 py-1.5`} />
      </label>
      {!c ? (
        <label className="text-xs">
          <span className="mb-1 block text-ink-500">{t.grades.term}</span>
          <select key={`t${v.term ?? ""}`} name="term" defaultValue={v.term ?? term ?? "1"} className={`${inputClass} w-36 py-1.5`}>
            <option value="1">{t.grades.terms["1"]}</option>
            <option value="2">{t.grades.terms["2"]}</option>
          </select>
        </label>
      ) : <input type="hidden" name="term" value={c.term} />}
      {languages.map((l) => (
        <label key={l} className="min-w-40 flex-1 text-xs">
          <span className="mb-1 block text-ink-500">{k.names[l]}</span>
          <input name={`name_${l}`} dir={LANG_DIR[l]} lang={l} maxLength={160} defaultValue={v[`name_${l}`] ?? c?.names?.[l] ?? ""} className={`${inputClass} w-full py-1.5`} />
        </label>
      ))}
      {c && (
        <label className="flex items-center gap-1.5 pb-2 text-xs">
          <input type="checkbox" name="active" value="1" defaultChecked={v.active !== undefined ? v.active === "1" : c.active} className="size-4 accent-brand-600" />
          {k.active}
        </label>
      )}
      <Button variant="secondary" className="py-1.5" disabled={pending}>{pending ? t.form.working : c ? t.setup.save : k.add}</Button>
      <div className="basis-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}
