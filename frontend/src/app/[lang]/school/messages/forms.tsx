"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Named } from "@/lib/school";
import { DIARY_FILE_ACCEPT, DIARY_FILES_PER_ENTRY, diaryFileProblem, fileSize } from "@/lib/diary-files";
import { deleteAnnouncement, postAnnouncement, sendFamilyMessage, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Posts a notice to families: the whole school, some levels or some classes (teachers: their classes only),
 * with up to 5 files sent once the notice is saved. */
export function AnnouncementForm({ t, locale, back, classes, levels, wholeSchool }: {
  t: T; locale: Locale; back: string; classes: Named[]; levels: Named[]; wholeSchool: boolean;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(postAnnouncement, {});
  const only = !wholeSchool && classes.length === 1 ? String(classes[0].id) : "";
  const v = { title: "", body: "", audience: wholeSchool ? "school" : "class", target: only, email: "1", ...state.values };
  const [audience, setAudience] = useState(v.audience);
  const k = t.messages;
  const d = t.diary;
  const targets = audience === "level" ? levels : classes;
  const chosen = new Set(v.target.split(",").filter(Boolean));
  const [picked, setPicked] = useState<File[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: string[]; finished: boolean } | null>(null);
  const router = useRouter();
  const sent = useRef<number | null>(null);

  function pick(list: FileList | null) {
    const next = [...picked];
    const bad: string[] = [];
    for (const f of Array.from(list ?? [])) {
      const problem = diaryFileProblem(f);
      if (problem) bad.push(`${f.name}: ${d.fileProblems[problem]}`);
      else if (next.length >= DIARY_FILES_PER_ENTRY) bad.push(`${f.name}: ${k.tooManyFiles.replace("{n}", String(DIARY_FILES_PER_ENTRY))}`);
      else next.push(f);
    }
    setPicked(next);
    setProblems(bad);
  }

  // The notice is saved: send its files one by one, then have it emailed (if asked) and go back to the list.
  useEffect(() => {
    const notice = state.entry;
    const next = state.next;
    if (!notice || !next || sent.current === notice) return;
    sent.current = notice;
    (async () => {
      const failed: string[] = [];
      setProgress({ done: 0, total: picked.length, failed, finished: false });
      for (const [i, f] of picked.entries()) {
        const body = new FormData();
        body.set("announcement", String(notice));
        body.set("lang", locale);
        body.set("file", f);
        const res = await fetch("/api/announcement-file", { method: "POST", body }).catch(() => null);
        if (!res?.ok) {
          const err = (await res?.json().catch(() => null))?.error as string | undefined;
          const known = err && err in d.fileProblems ? d.fileProblems[err as keyof typeof d.fileProblems] : err;
          failed.push(`${f.name}: ${known || d.fileFailed}`);
        }
        setProgress({ done: i + 1, total: picked.length, failed: [...failed], finished: false });
      }
      const body = new FormData();
      body.set("announcement", String(notice));
      body.set("lang", locale);
      body.set("send", "1");
      await fetch("/api/announcement-file", { method: "POST", body }).catch(() => null);  // else the server sends it later
      setProgress({ done: picked.length, total: picked.length, failed: [...failed], finished: true });
      if (failed.length === 0) router.push(next);
      else router.refresh();
    })();
  }, [state.entry, state.next, picked, locale, router, d]);

  if (progress && state.next) {
    return (
      <div className="flex flex-col gap-3 text-sm" role="status">
        <p className="font-semibold">{d.uploading.replace("{done}", String(progress.done)).replace("{total}", String(progress.total))}</p>
        {progress.failed.length > 0 && progress.finished && (
          <>
            <ul className="list-inside list-disc text-danger-700">{progress.failed.map((f) => <li key={f}><bdi>{f}</bdi></li>)}</ul>
            <a href={state.next} className="font-semibold text-brand-700 hover:underline">{d.continue}</a>
          </>
        )}
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="with_files" value={picked.length ? "1" : ""} />
      {wholeSchool ? (
        <Field label={k.audience}>
          <select name="audience" value={audience} onChange={(e) => setAudience(e.target.value)} className={inputClass}>
            <option value="school">{k.audiences.school}</option>
            <option value="level">{k.audiences.levels}</option>
            <option value="class">{k.audiences.classes}</option>
          </select>
        </Field>
      ) : <input type="hidden" name="audience" value="class" />}
      {audience !== "school" && (
        <fieldset key={`${audience}-${v.target}`}>
          <legend className="mb-1 text-sm font-medium text-ink-700">{audience === "level" ? k.chooseLevels : k.chooseClasses}</legend>
          {targets.length === 0 ? <p className="text-sm text-ink-500">—</p> : (
            <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">
              {targets.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm ring-1 ring-sand-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-500">
                  <input type="checkbox" name="target" value={c.id} defaultChecked={chosen.has(String(c.id))} className="size-4 accent-brand-600" />
                  <bdi>{c.name}</bdi>
                </label>
              ))}
            </div>
          )}
          {targets.length > 1 && <p className="mt-1 text-xs text-ink-500">{k.severalHelp}</p>}
        </fieldset>
      )}
      <Field label={k.subject}>
        <input name="title" required maxLength={120} dir="auto" defaultValue={v.title} className={inputClass} />
      </Field>
      <Field label={k.body}>
        <textarea name="body" required rows={4} maxLength={4000} dir="auto" defaultValue={v.body} className={inputClass} />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink-700">{d.files}</legend>
        {picked.length < DIARY_FILES_PER_ENTRY ? (
          <>
            {/* One button: on a phone the system itself offers the camera, the photo library or a file. */}
            <label className="w-fit cursor-pointer rounded-lg bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-sand-200 focus-within:ring-2 focus-within:ring-brand-500 hover:bg-sand-100">
              📎 {d.addFiles}
              <input type="file" multiple accept={DIARY_FILE_ACCEPT} className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
            </label>
            <p className="text-xs text-ink-500">{d.filesHelp}</p>
          </>
        ) : <p className="text-xs text-ink-500">{k.tooManyFiles.replace("{n}", String(DIARY_FILES_PER_ENTRY))}</p>}
        {picked.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {picked.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-1.5">
                <span className="min-w-0 truncate"><bdi>{f.name}</bdi> <bdi dir="ltr" className="text-xs text-ink-500">({fileSize(f.size, locale)})</bdi></span>
                <button type="button" onClick={() => setPicked(picked.filter((_, j) => j !== i))} className="text-xs font-semibold text-danger-700 hover:underline">{d.removeFile}</button>
              </li>
            ))}
          </ul>
        )}
        {problems.length > 0 && <ul className="text-xs text-danger-700">{problems.map((p) => <li key={p}><bdi>{p}</bdi></li>)}</ul>}
      </fieldset>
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
