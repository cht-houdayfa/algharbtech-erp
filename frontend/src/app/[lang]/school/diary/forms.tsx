"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { deleteDiary, saveDiary, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";
import { DIARY_FILE_ACCEPT, DIARY_FILES_PER_ENTRY, diaryFileHref, diaryFileProblem, fileSize } from "@/lib/diary-files";
import type { DiaryFile } from "@/lib/school";

type T = Dictionary["school"];
export type DiaryDraft = { subject: string; date: string; content: string; homework: string; due_date: string };

/** Writes a lesson of the class diary: subject, day, what was done and the homework with its due date. */
export function DiaryForm({ t, locale, classId, back, subjects, draft, editing, min, max, files = [] }: {
  t: T; locale: Locale; classId: number; back: string; subjects: { id: number; name: string }[];
  draft: DiaryDraft; editing: boolean; min: string; max: string; files?: DiaryFile[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveDiary, {});
  const v = { ...draft, ...state.values };
  const k = t.diary;
  const [picked, setPicked] = useState<File[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: string[] } | null>(null);
  const router = useRouter();
  const sent = useRef<number | null>(null);
  const room = DIARY_FILES_PER_ENTRY - files.length;

  function pick(list: FileList | null) {
    const next = [...picked];
    const bad: string[] = [];
    for (const f of Array.from(list ?? [])) {
      const problem = diaryFileProblem(f);
      if (problem) bad.push(`${f.name}: ${k.fileProblems[problem]}`);
      else if (next.length >= room) bad.push(`${f.name}: ${k.fileProblems.tooMany.replace("{n}", String(DIARY_FILES_PER_ENTRY))}`);
      else next.push(f);
    }
    setPicked(next);
    setProblems(bad);
  }

  // The entry is saved: send the chosen files one by one, then go back to the week.
  useEffect(() => {
    const entry = state.entry;
    const next = state.next;
    if (!entry || !next || sent.current === entry) return;
    sent.current = entry;
    (async () => {
      const failed: string[] = [];
      setProgress({ done: 0, total: picked.length, failed });
      for (const [i, f] of picked.entries()) {
        const body = new FormData();
        body.set("entry", String(entry));
        body.set("lang", locale);
        body.set("file", f);
        const res = await fetch("/api/diary-file", { method: "POST", body }).catch(() => null);
        if (!res?.ok) {
          const err = (await res?.json().catch(() => null))?.error as string | undefined;
          const known = err && err in k.fileProblems ? k.fileProblems[err as keyof typeof k.fileProblems] : err;
          failed.push(`${f.name}: ${known || k.fileFailed}`);
        }
        setProgress({ done: i + 1, total: picked.length, failed: [...failed] });
      }
      if (failed.length === 0) router.push(next);
      else router.refresh();
    })();
  }, [state.entry, state.next, picked, locale, router, k]);

  if (progress && state.next) {
    return (
      <div className="flex flex-col gap-3 text-sm" role="status">
        <p className="font-semibold">{k.uploading.replace("{done}", String(progress.done)).replace("{total}", String(progress.total))}</p>
        {progress.failed.length > 0 && progress.done === progress.total && (
          <>
            <ul className="list-inside list-disc text-danger-700">{progress.failed.map((f) => <li key={f}><bdi>{f}</bdi></li>)}</ul>
            <a href={state.next} className="font-semibold text-brand-700 hover:underline">{k.continue}</a>
          </>
        )}
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="with_files" value={picked.length ? "1" : ""} />
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="back" value={back} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.subject}>
          <select key={`s${v.subject}`} name="subject" required defaultValue={v.subject} className={inputClass}>
            <option value="" disabled>—</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label={k.date}>
          <input name="date" type="date" required dir="ltr" min={min} max={max} defaultValue={v.date} className={inputClass} />
        </Field>
      </div>
      <Field label={k.content} help={k.contentHelp}>
        <textarea name="content" dir="auto" rows={3} maxLength={4000} defaultValue={v.content} className={inputClass} />
      </Field>
      <Field label={k.homework} help={k.homeworkHelp}>
        <textarea name="homework" dir="auto" rows={2} maxLength={4000} defaultValue={v.homework} className={inputClass} />
      </Field>
      <Field label={k.dueDate}>
        <input name="due_date" type="date" dir="ltr" min={v.date || min} defaultValue={v.due_date} className={`${inputClass} sm:w-56`} />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-ink-700">{k.files}</legend>
        {files.length > 0 && <DiaryFileList t={t} locale={locale} files={files} />}
        {room > 0 ? (
          <>
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer rounded-lg bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
                📎 {k.addFiles}
                <input type="file" multiple accept={DIARY_FILE_ACCEPT} className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
              </label>
              <label className="cursor-pointer rounded-lg bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
                📷 {k.takePhoto}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
              </label>
            </div>
            <p className="text-xs text-ink-500">{k.filesHelp}</p>
          </>
        ) : <p className="text-xs text-ink-500">{k.fileProblems.tooMany.replace("{n}", String(DIARY_FILES_PER_ENTRY))}</p>}
        {picked.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {picked.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-1.5">
                <span className="min-w-0 truncate"><bdi>{f.name}</bdi> <bdi dir="ltr" className="text-xs text-ink-500">({fileSize(f.size, locale)})</bdi></span>
                <button type="button" onClick={() => setPicked(picked.filter((_, j) => j !== i))} className="text-xs font-semibold text-danger-700 hover:underline">{k.removeFile}</button>
              </li>
            ))}
          </ul>
        )}
        {problems.length > 0 && <ul className="text-xs text-danger-700">{problems.map((p) => <li key={p}><bdi>{p}</bdi></li>)}</ul>}
      </fieldset>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : editing ? t.setup.save : k.add}</Button>
    </form>
  );
}

/** The files already on an entry, each with its remove button (the person who added it, or the office). */
function DiaryFileList({ t, locale, files }: { t: T; locale: Locale; files: DiaryFile[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  async function remove(id: number) {
    setBusy(id);
    setError("");
    const res = await fetch(`/api/diary-file?id=${id}&lang=${locale}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError(((await res?.json().catch(() => null))?.error as string) || t.diary.fileFailed);
    setBusy(null);
    router.refresh();
  }
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {files.map((f) => (
        <li key={f.id} className="flex items-center justify-between gap-2 rounded-lg bg-sand-50 px-3 py-1.5">
          <a href={diaryFileHref(f.id)} target="_blank" rel="noopener" className="min-w-0 truncate text-brand-700 hover:underline">
            <bdi>{f.name}</bdi> <bdi dir="ltr" className="text-xs text-ink-500">({fileSize(f.size, locale)})</bdi>
          </a>
          <button type="button" disabled={busy === f.id} onClick={() => remove(f.id)}
            className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.diary.removeFile}</button>
        </li>
      ))}
      {error && <li role="alert" className="text-xs text-danger-700"><bdi>{error}</bdi></li>}
    </ul>
  );
}

export function DeleteDiary({ t, locale, entry, back }: { t: T; locale: Locale; entry: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteDiary, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="entry" value={entry} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.diary.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
