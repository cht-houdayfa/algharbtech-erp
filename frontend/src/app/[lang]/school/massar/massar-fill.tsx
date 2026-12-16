"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ExamChoice } from "@/lib/school";
import { fillMassar, scanMassar, type MassarFilled, type MassarSheet } from "../actions";
import { ErrorNote } from "../error-note";

/** Fills the marks file exported from Massar: the teacher uploads it, picks the sheet, the column, the class's subject,
 * term and test, and downloads the same file with the marks written next to each pupil's Massar code. */
export function MassarFill({ t, locale, choices, term }: { t: Dictionary["school"]; locale: Locale; choices: ExamChoice[]; term: "1" | "2" }) {
  const k = t.massar;
  const fileRef = useRef<HTMLInputElement>(null);
  const [sheets, setSheets] = useState<MassarSheet[] | null>(null);
  const [sheet, setSheet] = useState("");
  const [pair, setPair] = useState(choices[0] ? `${choices[0].class_id}:${choices[0].subject_id}` : "");
  const [scale, setScale] = useState("");
  const [error, setError] = useState<string>();
  const [filled, setFilled] = useState<MassarFilled | null>(null);
  const [url, setUrl] = useState("");
  const [pending, start] = useTransition();
  const choice = choices.find((c) => `${c.class_id}:${c.subject_id}` === pair);
  const current = sheets?.find((s) => s.name === sheet);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const form = () => {
    const fd = new FormData();
    fd.set("lang", locale);
    const file = fileRef.current?.files?.[0];
    if (file) fd.set("file", file);
    return fd;
  };

  const scan = () => start(async () => {
    setError(undefined); setFilled(null); setSheets(null); setUrl("");
    const res = await scanMassar(form());
    if (res.error) return setError(res.error);
    const list = res.sheets ?? [];
    setSheets(list);
    setSheet(list[0]?.name ?? "");
  });

  const fill = (data: FormData) => start(async () => {
    setError(undefined); setFilled(null); setUrl("");
    const fd = form();
    for (const [name, value] of data.entries()) fd.set(name, value);
    const res = await fillMassar(fd);
    if (res.error || !res.filled) return setError(res.error ?? "generic");
    const bytes = Uint8Array.from(atob(res.filled.data), (c) => c.charCodeAt(0));
    setUrl(URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })));
    setFilled(res.filled);
  });

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-1 text-sm text-ink-500">
        <li>1. {k.step1}</li>
        <li>2. {k.step2}</li>
        <li>3. {k.step3}</li>
      </ol>
      <Field label={k.file} help={k.fileHelp}>
        <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={() => { setSheets(null); setFilled(null); setUrl(""); setError(undefined); }}
          className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-sand-100 file:px-3 file:py-2 file:font-semibold" />
      </Field>
      {!sheets && <Button type="button" className="w-fit" disabled={pending} onClick={scan}>{pending ? t.form.working : k.read}</Button>}
      {sheets && (
        <form action={fill} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={k.sheet}>
              <select name="sheet" value={sheet} onChange={(e) => setSheet(e.target.value)} className={inputClass}>
                {sheets.map((s) => <option key={s.name} value={s.name}>{s.name} · {k.pupils.replace("{n}", String(s.pupils))}</option>)}
              </select>
            </Field>
            <Field label={k.column} help={k.columnHelp}>
              <select key={sheet} name="column" required defaultValue="" className={inputClass}>
                <option value="" disabled>—</option>
                {current?.columns.map((c) => (
                  <option key={c.index} value={c.index}>{c.header || k.columnN.replace("{n}", String(c.index))}{c.filled ? ` · ${k.filled.replace("{n}", String(c.filled))}` : ""}</option>
                ))}
              </select>
            </Field>
            <Field label={t.exams.classSubject}>
              <select name="pair" value={pair} onChange={(e) => setPair(e.target.value)} className={inputClass}>
                {choices.map((c) => <option key={`${c.class_id}:${c.subject_id}`} value={`${c.class_id}:${c.subject_id}`}>{c.class_name} · {c.subject_name}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={k.term}>
                <select name="term" defaultValue={term} className={inputClass}>
                  <option value="1">{k.termN.replace("{n}", "1")}</option>
                  <option value="2">{k.termN.replace("{n}", "2")}</option>
                </select>
              </Field>
              <Field label={t.exams.test}>
                <select name="test" defaultValue="1" className={inputClass}>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{t.exams.testN.replace("{n}", String(n))}</option>)}
                </select>
              </Field>
            </div>
            <Field label={k.scale} help={k.scaleHelp}>
              <select name="scale" value={scale} onChange={(e) => setScale(e.target.value)} className={inputClass}>
                <option value="">{k.scaleAuto.replace("{n}", choice?.primary ? "10" : "20")}</option>
                <option value="10">{k.outOf.replace("{n}", "10")}</option>
                <option value="20">{k.outOf.replace("{n}", "20")}</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.fill}</Button>
            <button type="button" onClick={scan} disabled={pending} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{k.reread}</button>
          </div>
        </form>
      )}
      <ErrorNote t={t} error={error} />
      {filled && url && <MassarReport t={t} filled={filled} url={url} />}
    </div>
  );
}

function MassarReport({ t, filled, url }: { t: Dictionary["school"]; filled: MassarFilled; url: string }) {
  const k = t.massar;
  return (
    <section role="status" className="flex flex-col gap-3 rounded-xl bg-success-100/60 p-4 text-sm ring-1 ring-success-100">
      <p className="font-semibold text-success-700">{k.written.replace("{n}", String(filled.written)).replace("{scale}", String(filled.scale))}</p>
      <a href={url} download={filled.filename} className="inline-flex w-fit rounded-xl bg-brand-600 px-4 py-2.5 font-semibold text-white shadow-sm hover:bg-brand-700">
        {k.download} <bdi className="ms-1 font-normal" dir="ltr">{filled.filename}</bdi>
      </a>
      <p className="text-ink-700">{k.uploadBack}</p>
      {filled.no_mark.length > 0 && <Names title={k.noMark} names={filled.no_mark.map((p) => p.name)} />}
      {filled.missing.length > 0 && <Names title={k.missing} names={filled.missing.map((p) => p.name)} />}
      {filled.no_code.length > 0 && <Names title={k.noCode} names={filled.no_code} />}
      {filled.unknown > 0 && <p className="text-warning-700">{k.unknown.replace("{n}", String(filled.unknown))}</p>}
    </section>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  return (
    <div>
      <p className="font-semibold text-warning-700">{title}</p>
      <p className="text-ink-700">{names.map((n, i) => <bdi key={i}>{i > 0 && " · "}{n}</bdi>)}</p>
    </div>
  );
}
