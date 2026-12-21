"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { DocKind, Named } from "@/lib/school";
import { ErrorNote } from "../../school/error-note";
import { requestParentDoc, signParentContract, type ParentFormState } from "../actions";

/** Online signature: the guardian's full name and the acceptance box. */
export function SignContractForm({ dict, locale, contract, name }: { dict: Dictionary; locale: Locale; contract: number; name: string }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(signParentContract, {});
  const k = dict.parent.papers;
  const v = { name, agree: "", ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="contract" value={contract} />
      <Field label={k.fullName}><input name="name" required maxLength={120} defaultValue={v.name} autoComplete="name" className={inputClass} /></Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="agree" value="1" defaultChecked={v.agree === "1"} className="mt-0.5 size-4" /> {k.agree}
      </label>
      <p className="text-xs text-ink-500">{k.signHelp}</p>
      <ErrorNote t={dict.school} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? dict.school.form.working : k.sign}</Button>
    </form>
  );
}

export function DocRequestForm({ dict, locale, kinds, pupils }: { dict: Dictionary; locale: Locale; kinds: DocKind[]; pupils: Named[] }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(requestParentDoc, {});
  const k = dict.school.contracts;
  const v = { student: String(pupils[0]?.id ?? ""), kind: "certificate", note: "", ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      {pupils.length > 1 ? (
        <Field label={k.pupil}>
          <select name="student" defaultValue={v.student} className={inputClass}>{pupils.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Field>
      ) : <input type="hidden" name="student" value={v.student} />}
      <Field label={k.docKind}>
        <select name="kind" defaultValue={v.kind} className={inputClass}>{kinds.map((x) => <option key={x} value={x}>{k.docKinds[x]}</option>)}</select>
      </Field>
      <Field label={k.note} help={dict.parent.papers.noteHelp}><input name="note" maxLength={200} defaultValue={v.note} className={inputClass} /></Field>
      <ErrorNote t={dict.school} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? dict.school.form.working : dict.parent.papers.request}</Button>
    </form>
  );
}
