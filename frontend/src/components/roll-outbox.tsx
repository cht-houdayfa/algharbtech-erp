"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { sendRoll } from "@/app/[lang]/school/roll-actions";
import { deliverRoll, onRollsChange, pendingRolls, type RollItem } from "@/lib/roll-outbox";

type T = { pending: string; dontSignOut: string; sent: string; conflict: string; refused: string };

const EMPTY = "[]";
const snapshot = () => {
  try {
    return localStorage.getItem("roll-outbox") ?? EMPTY;
  } catch {
    return EMPTY;
  }
};

/** Rolls kept on this phone and not sent yet: says so, and sends them when the app opens online or the connection
 * comes back. */
export function RollOutbox({ t }: { t: T }) {
  const router = useRouter();
  const raw = useSyncExternalStore(onRollsChange, snapshot, () => EMPTY);
  const items: RollItem[] = raw === EMPTY ? [] : pendingRolls();
  const [notes, setNotes] = useState<{ id: string; tone: "ok" | "warn"; text: string }[]>([]);

  useEffect(() => {
    let live = true;
    async function flush() {
      for (const item of pendingRolls()) {
        const res = await deliverRoll(item, sendRoll);
        if (!res || !live) continue;
        const name = `${item.className} · ${item.date}`;
        if (res.ok) {
          setNotes((n) => [...n, { id: item.requestId, tone: res.conflict ? "warn" : "ok", text: (res.conflict ? t.conflict : t.sent).replace("{name}", name) }]);
          router.refresh();
        } else if (!res.retry) {
          setNotes((n) => [...n, { id: item.requestId, tone: "warn", text: `${t.refused.replace("{name}", name)} ${res.error}` }]);
        }
      }
    }
    flush();
    window.addEventListener("online", flush);
    return () => {
      live = false;
      window.removeEventListener("online", flush);
    };
  }, [router, t]);

  if (items.length === 0 && notes.length === 0) return null;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 pt-3">
      {items.length > 0 && (
        <p role="status" className="rounded-xl bg-warning-100 px-3 py-2 text-sm text-warning-700">
          ⏳ {t.pending.replace("{count}", String(items.length)).replace("{names}", items.map((i) => i.className).join("، "))} {t.dontSignOut}
        </p>
      )}
      {notes.map((n) => (
        <p key={n.id} role="status" className={`flex items-start justify-between gap-2 rounded-xl px-3 py-2 text-sm ${n.tone === "ok" ? "bg-success-100 text-success-700" : "bg-warning-100 text-warning-700"}`}>
          <span>{n.text}</span>
          <button type="button" aria-label="×" onClick={() => setNotes((all) => all.filter((x) => x.id !== n.id))} className="px-1 font-bold">×</button>
        </p>
      ))}
    </div>
  );
}
