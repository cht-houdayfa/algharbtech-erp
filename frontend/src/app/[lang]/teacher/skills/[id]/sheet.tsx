"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { compOutbox, type CompItem, type CompLine } from "@/lib/comp-outbox";
import { newRequestId } from "@/lib/outbox";
import type { Competency, MasteryLevel, Named, Term } from "@/lib/school";
import { sendRatings } from "../actions";

type Level = "" | MasteryLevel;
const LEVELS: MasteryLevel[] = ["1", "2", "3"];
const TONE: Record<MasteryLevel, string> = {
  "1": "bg-warning-100 text-warning-700 ring-warning-700", "2": "bg-brand-50 text-brand-700 ring-brand-700", "3": "bg-success-100 text-success-700 ring-success-700",
};

/** Rating a class on a subject's competencies for a term: pick a competency, one tap per pupil (tap again to clear),
 * or set every pupil not rated yet at once and fix the exceptions. Kept on the phone until sent. */
export function SkillsSheet({ t, locale, classId, className, subjectId, term, competencies, pupils, saved }: {
  t: Dictionary["teacher"]["skills"]; locale: Locale; classId: number; className: string; subjectId: number; term: Term;
  competencies: Competency[]; pupils: Named[]; saved: Record<string, Record<string, MasteryLevel>>;
}) {
  const router = useRouter();
  const offline = useOffline();
  const draftKey = `comp-draft:${classId}:${subjectId}:${term}`;
  const [current, setCurrent] = useState(competencies[0]?.id ?? 0);
  const [changes, setChanges] = useState<Record<string, Level>>({});
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [note, setNote] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const comp = competencies.find((c) => c.id === current);
  const count = Object.keys(changes).length;

  // Read after the first render (the server has no draft), so the page hydrates as rendered.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = JSON.parse(localStorage.getItem(draftKey) ?? "{}");
        if (raw && typeof raw === "object" && !Array.isArray(raw)) setChanges(raw);
      } catch { /* no draft */ }
    });
    return () => clearTimeout(timer);
  }, [draftKey]);
  function update(next: Record<string, Level>) {
    setChanges(next);
    try {
      if (Object.keys(next).length) localStorage.setItem(draftKey, JSON.stringify(next));
      else localStorage.removeItem(draftKey);
    } catch { /* storage off: the draft lives while the page is open */ }
  }

  const levelOf = (sid: number, cid: number): Level => {
    const k = `${sid}:${cid}`;
    return k in changes ? changes[k] : (saved[String(sid)]?.[String(cid)] ?? "");
  };
  function set(sid: number, level: Level) {
    const k = `${sid}:${current}`;
    const was = saved[String(sid)]?.[String(current)] ?? "";
    const next = { ...changes };
    if (level === was) delete next[k];
    else next[k] = level;
    setNote(null);
    update(next);
  }
  function rest(level: MasteryLevel) {
    const next = { ...changes };
    for (const p of pupils) if (!levelOf(p.id, current)) next[`${p.id}:${current}`] = level;
    update(next);
  }

  async function send() {
    if (!count) return;
    const lines: CompLine[] = Object.entries(changes).map(([k, level]) => {
      const [sid, cid] = k.split(":").map(Number);
      return { student_id: sid, competency_id: cid, level };
    });
    const item: CompItem = { requestId: newRequestId(), lang: locale, classId, className, subjectId, term, date: new Date().toISOString().slice(0, 10), takenAt: Date.now(), lines };
    compOutbox.keep(item);
    setPhase("sending");
    const res = await compOutbox.deliver(item, sendRatings);
    setPhase("idle");
    if (!res || (!res.ok && res.retry)) {
      update({});
      return setNote({ tone: "warn", text: t.kept });
    }
    if (!res.ok) return setNote({ tone: "warn", text: `${t.refused} ${res.error}` });
    update({});
    setNote({ tone: res.conflict ? "warn" : "ok", text: res.conflict ? t.someSkipped : t.sent.replace("{n}", String(lines.length)) });
    router.refresh();
  }

  const ratedHere = pupils.filter((p) => levelOf(p.id, current)).length;
  return (
    <div className="flex flex-col gap-4 pb-24">
      <div className="sticky top-0 z-10 -mx-4 bg-sand-50/95 px-4 py-2 backdrop-blur">
        <div role="radiogroup" aria-label={t.competency} className="flex gap-2 overflow-x-auto pb-1">
          {competencies.map((c) => {
            const done = pupils.every((p) => levelOf(p.id, c.id));
            return (
              <button key={c.id} type="button" role="radio" aria-checked={current === c.id} onClick={() => setCurrent(c.id)} title={c.name}
                className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold ${current === c.id ? "bg-brand-600 text-white" : "bg-white text-ink-700 ring-1 ring-sand-200"}`}>
                <bdi>{c.code}</bdi>{done && <span aria-label={t.complete}>✓</span>}
              </button>
            );
          })}
        </div>
        {comp && <p className="mt-1 text-sm font-medium">{comp.name}</p>}
        <p className="text-xs text-ink-500">{t.progress.replace("{n}", String(ratedHere)).replace("{total}", String(pupils.length))}</p>
      </div>

      {ratedHere < pupils.length && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-500">{t.rest}</span>
          {LEVELS.map((lv) => (
            <button key={lv} type="button" onClick={() => rest(lv)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ${TONE[lv]}`}>{t.levels[lv]}</button>
          ))}
        </div>
      )}

      <ul className="divide-y divide-sand-100 rounded-card bg-white px-4 ring-1 ring-sand-200">
        {pupils.map((p) => {
          const level = levelOf(p.id, current);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="min-w-36 flex-1 text-sm font-medium">{p.name}{`${p.id}:${current}` in changes && <span className="text-brand-700"> •</span>}</span>
              <span role="radiogroup" aria-label={p.name} className="flex gap-1">
                {LEVELS.map((lv) => (
                  <button key={lv} type="button" role="radio" aria-checked={level === lv} onClick={() => set(p.id, level === lv ? "" : lv)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${level === lv ? `${TONE[lv]} ring-1` : "bg-sand-100 text-ink-500"}`}>
                    {t.short[lv]}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {LEVELS.some((lv) => t.short[lv] !== t.levels[lv]) && (
        <p className="text-xs text-ink-500">{LEVELS.filter((lv) => t.short[lv] !== t.levels[lv]).map((lv) => `${t.short[lv]} = ${t.levels[lv]}`).join(" · ")}</p>
      )}

      {note && <p role="status" className={`rounded-xl px-3 py-2 text-sm ${note.tone === "ok" ? "bg-success-100 text-success-700" : "bg-warning-100 text-warning-700"}`}>{note.text}</p>}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-sand-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <Button type="button" className="flex-1 sm:flex-none" disabled={phase === "sending" || count === 0} onClick={send}>
            {phase === "sending" ? (offline ? t.waiting : t.sending) : t.save.replace("{n}", String(count))}
          </Button>
          {count > 0 && <button type="button" onClick={() => update({})} className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">{t.discard}</button>}
        </div>
      </div>
    </div>
  );
}
