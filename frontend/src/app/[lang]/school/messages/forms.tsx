"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Named } from "@/lib/school";
import { deleteAnnouncement, postAnnouncement, sendFamilyMessage, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Posts a notice to families: the whole school, a level or a class (teachers: their classes only). */
export function AnnouncementForm({ t, locale, back, classes, levels, wholeSchool }: {
  t: T; locale: Locale; back: string; classes: Named[]; levels: Named[]; wholeSchool: boolean;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(postAnnouncement, {});
  const v = { title: "", body: "", audience: wholeSchool ? "school" : "class", target: "", email: "1", ...state.values };
  const [audience, setAudience] = useState(v.audience);
  const k = t.messages;
  const targets = audience === "level" ? levels : classes;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.audience}>
          {wholeSchool ? (
            <select name="audience" value={audience} onChange={(e) => setAudience(e.target.value)} className={inputClass}>
              <option value="school">{k.audiences.school}</option>
              <option value="level">{k.audiences.level}</option>
              <option value="class">{k.audiences.class}</option>
            </select>
          ) : <><input type="hidden" name="audience" value="class" /><p className="py-2.5 text-sm">{k.audiences.class}</p></>}
        </Field>
        {audience !== "school" && (
          <Field label={audience === "level" ? k.audiences.level : k.audiences.class}>
            <select key={`${audience}-${v.target}`} name="target" required defaultValue={v.target} className={inputClass}>
              <option value="" disabled>—</option>
              {targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label={k.subject}>
        <input name="title" required maxLength={120} dir="auto" defaultValue={v.title} className={inputClass} />
      </Field>
      <Field label={k.body}>
        <textarea name="body" required rows={4} maxLength={4000} dir="auto" defaultValue={v.body} className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="email" value="1" defaultChecked={v.email === "1"} className="size-4 accent-brand-600" />
        {k.emailToo}
      </label>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.post}</Button>
    </form>
  );
}

export function DeleteAnnouncement({ t, locale, notice, back }: { t: T; locale: Locale; notice: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteAnnouncement, {});
  return (
    <form action={action} className="mt-1">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="announcement" value={notice} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.messages.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** The office writes to a family, optionally about one of its children. */
export function MessageForm({ t, locale, family, pupils }: { t: T; locale: Locale; family: number; pupils: Named[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(sendFamilyMessage, {});
  const v = { body: "", student: "", ...state.values };
  const k = t.messages;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="family" value={family} />
      {pupils.length > 1 && (
        <Field label={k.about}>
          <select key={`c${v.student}`} name="student" defaultValue={v.student} className={inputClass}>
            <option value="">{k.aboutNone}</option>
            {pupils.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      )}
      {pupils.length === 1 && <input type="hidden" name="student" value={pupils[0].id} />}
      <Field label={k.reply}>
        <textarea name="body" required rows={3} maxLength={4000} dir="auto" defaultValue={v.body} className={inputClass} />
      </Field>
      <p className="text-xs text-ink-500">{k.replyHelp}</p>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.send}</Button>
    </form>
  );
}
