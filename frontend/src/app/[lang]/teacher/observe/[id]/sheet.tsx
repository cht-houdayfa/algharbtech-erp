"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { obsOutbox, type ObsItem } from "@/lib/obs-outbox";
import { newRequestId } from "@/lib/outbox";
import type { ObsCategory, Observation } from "@/lib/school";
import { deleteObservation, sendObservations } from "../actions";

type Pending = { key: string; student_id: number; category_id: number; note: string; inform: boolean };
type Pupil = { id: number; name: string };

const TONE = { positive: "bg-success-100 text-success-700 ring-success-700", negative: "bg-warning-100 text-warning-700 ring-warning-700", neutral: "bg-brand-50 text-brand-700 ring-brand-700" };

/** The lesson's sheet on the teacher's phone: pick a kind, tap the pupils, send at the end. What was tapped stays on
 * the phone (a draft) until it is sent; without signal it is sent by itself when the connection is back. */
export function ObserveSheet({ t, locale, classId, className, subjectId, date, today, categories, pupils, saved }: {
  t: Dictionary["teacher"]["observe"]; locale: Locale; classId: number; className: string; subjectId: number | null;
  date: string; today: string; categories: ObsCategory[]; pupils: Pupil[]; saved: Observation[];
}) {
  const router = useRouter();
  const offline = useOffline();
  const draftKey = `obs-draft:${classId}:${subjectId ?? 0}:${date}`;
  const [kind, setKind] = useState(categories[0]?.id ?? 0);
  const [pending, setPending] = useState<Pending[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [note, setNote] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const cats = new Map(categories.map((c) => [c.id, c]));
  const names = new Map(pupils.map((p) => [p.id, p.name]));
  const current = cats.get(kind);

  // The draft survives a closed app or a page left by mistake.
  // Read after the first render (the server has no draft), so the page hydrates as rendered.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = JSON.parse(localStorage.getItem(draftKey) ?? "[]");
        if (Array.isArray(raw) && raw.length) setPending(raw.filter((p: Pending) => names.has(p.student_id) && cats.has(p.category_id)));
      } catch { /* no draft */ }
    });
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  function update(next: Pending[]) {
    setPending(next);
    try {
      if (next.length) localStorage.setItem(draftKey, JSON.stringify(next));
      else localStorage.removeItem(draftKey);
    } catch { /* storage off: the draft lives while the page is open */ }
  }

  function tap(studentId: number) {
    if (!kind) return;
    setNote(null);
    update([...pending, { key: newRequestId(), student_id: studentId, category_id: kind, note: "", inform: false }]);
  }

  async function send() {
    if (!pending.length) return;
    const item: ObsItem = {
      requestId: newRequestId(), lang: locale, classId, className, subjectId, date, takenAt: Date.now(),
      lines: pending.map((p) => ({ student_id: p.student_id, category_id: p.category_id, note: p.note.trim().slice(0, 200), inform: p.inform })),
    };
    obsOutbox.keep(item);
    update([]);
    setOpen(null);
    setPhase("sending");
    const res = await obsOutbox.deliver(item, sendObservations);
    setPhase("idle");
    if (!res || (!res.ok && res.retry)) return setNote({ tone: "warn", text: t.kept });
    if (!res.ok) return setNote({ tone: "warn", text: `${t.refused} ${res.error}` });
    setNote({ tone: "ok", text: t.sent.replace("{n}", String(item.lines.length)) });
    router.refresh();
  }

  async function remove(obs: Observation) {
    setRemoving(obs.id);
    const res = await deleteObservation(locale, obs.id);
    setRemoving(null);
    if (!res.ok) return setNote({ tone: "warn", text: `${t.removeFailed} ${res.error ?? ""}` });
    router.refresh();
  }

  const badges = (studentId: number) => {
    const counts = new Map<number, number>();
    for (const o of saved) if (o.student_id === studentId) counts.set(o.category_id, (counts.get(o.category_id) ?? 0) + 1);
    for (const p of pending) if (p.student_id === studentId) counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1);
    return [...counts].map(([cid, n]) => `${cats.get(cid)?.icon ?? "•"}${n > 1 ? `×${n}` : ""}`).join(" ");
  };

  return (
    <div className="flex flex-col gap-4 pb-24">
      <div className="sticky top-0 z-10 -mx-4 bg-sand-50/95 px-4 py-2 backdrop-blur">
        <div role="radiogroup" aria-label={t.kind} className="flex gap-2 overflow-x-auto pb-1">
          {categories.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={kind === c.id} onClick={() => setKind(c.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold ${kind === c.id ? `${TONE[c.polarity]} ring-2` : "bg-white text-ink-700 ring-1 ring-sand-200"}`}>
              <span aria-hidden>{c.icon}</span>{c.name}
            </button>
          ))}
        </div>
        {current && <p className="mt-1 text-xs text-ink-500">{current.code === "homework_missing" ? t.hintHomework : t.hint.replace("{kind}", current.name)}</p>}
      </div>

      {pupils.length === 0 ? <p className="text-sm text-ink-500">{t.noPupils}</p> : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {pupils.map((p) => {
            const b = badges(p.id);
            return (
              <li key={p.id}>
                <button type="button" onClick={() => tap(p.id)}
                  className="flex min-h-16 w-full flex-col items-start justify-center rounded-xl bg-white px-3 py-2 text-start ring-1 ring-sand-200 active:bg-brand-50">
                  <span className="text-sm font-medium leading-tight">{p.name}</span>
                  {b && <span className="mt-1 text-xs" aria-label={t.noted}>{b}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {pending.length > 0 && (
        <section className="rounded-card bg-white p-4 ring-1 ring-sand-200">
          <h2 className="mb-2 font-semibold">{t.toSend.replace("{n}", String(pending.length))}</h2>
          <ul className="divide-y divide-sand-100 text-sm">
            {pending.map((p) => {
              const c = cats.get(p.category_id);
              return (
                <li key={p.key} className="py-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden>{c?.icon}</span>
                    <span className="flex-1"><span className="font-medium">{names.get(p.student_id)}</span> · <span className="text-ink-500">{c?.name}</span>
                      {p.inform && <span className="text-xs text-brand-700"> · {t.inform}</span>}</span>
                    <button type="button" onClick={() => setOpen(open === p.key ? null : p.key)} className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50">{t.note}</button>
                    <button type="button" aria-label={t.remove} onClick={() => update(pending.filter((x) => x.key !== p.key))} className="rounded-lg px-2 py-1 font-bold text-ink-500 hover:bg-sand-100">×</button>
                  </div>
                  {open === p.key && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <input value={p.note} maxLength={200} placeholder={t.notePlaceholder} aria-label={t.note}
                        onChange={(e) => update(pending.map((x) => (x.key === p.key ? { ...x, note: e.target.value } : x)))}
                        className={`${inputClass} min-w-48 flex-1 py-1.5 text-sm`} />
                      <label className="flex items-center gap-1.5 text-xs">
                        <input type="checkbox" checked={p.inform} onChange={(e) => update(pending.map((x) => (x.key === p.key ? { ...x, inform: e.target.checked } : x)))} className="size-4 accent-brand-600" />
                        {t.inform}
                      </label>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {note && <p role="status" className={`rounded-xl px-3 py-2 text-sm ${note.tone === "ok" ? "bg-success-100 text-success-700" : "bg-warning-100 text-warning-700"}`}>{note.text}</p>}

      <section className="rounded-card bg-white p-4 ring-1 ring-sand-200">
        <h2 className="mb-2 font-semibold">{t.saved}</h2>
        {saved.length === 0 ? <p className="text-sm text-ink-500">{t.none}</p> : (
          <ul className="divide-y divide-sand-100 text-sm">
            {[...saved].reverse().map((o) => {
              const c = cats.get(o.category_id);
              return (
                <li key={o.id} className="flex items-center gap-2 py-2">
                  <span aria-hidden>{c?.icon ?? "•"}</span>
                  <span className="flex-1">
                    <span className="font-medium">{names.get(o.student_id) ?? "—"}</span> · <span className="text-ink-500">{c?.name ?? ""}</span>
                    {o.note && <span className="block text-xs text-ink-500">{o.note}</span>}
                    {!o.mine && o.by && <span className="block text-xs text-ink-500">{o.by}</span>}
                  </span>
                  {o.mine && o.date === today && (
                    <button type="button" aria-label={t.remove} disabled={removing === o.id || offline} onClick={() => remove(o)}
                      className="rounded-lg px-2 py-1 font-bold text-ink-500 hover:bg-sand-100 disabled:opacity-40">×</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-sand-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <Button type="button" className="flex-1 sm:flex-none" disabled={phase === "sending" || pending.length === 0} onClick={send}>
            {phase === "sending" ? (offline ? t.waiting : t.sending) : t.send.replace("{n}", String(pending.length))}
          </Button>
          {pending.length > 0 && <button type="button" onClick={() => update(pending.slice(0, -1))} className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">{t.undo}</button>}
        </div>
      </div>
    </div>
  );
}
