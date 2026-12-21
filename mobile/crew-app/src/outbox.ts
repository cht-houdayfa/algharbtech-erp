// Pupils ticked with no network: kept on the phone and sent in order when it is back. The newest mark of a pupil on
// a run replaces an older one still waiting.
import type { Mark } from "./types";

/** at: when the pupil was ticked (seconds since 1970): the school keeps that time, not the time the mark arrives. */
export type PendingMark = { run_id: number; student_id: number; mark: Mark | null; at?: number };
type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "crew-marks";

export function pendingMarks(store: Store): PendingMark[] {
  try {
    const list = JSON.parse(store.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as PendingMark[]).filter((m) => m && typeof m.run_id === "number" && typeof m.student_id === "number") : [];
  } catch {
    return [];
  }
}

export function keepMark(store: Store, item: PendingMark) {
  const list = pendingMarks(store).filter((m) => !(m.run_id === item.run_id && m.student_id === item.student_id));
  store.setItem(KEY, JSON.stringify([...list, item]));
}

export function forgetMarks(store: Store, sent: PendingMark[]) {
  const done = new Set(sent.map((m) => `${m.run_id}:${m.student_id}:${m.mark}`));
  store.setItem(KEY, JSON.stringify(pendingMarks(store).filter((m) => !done.has(`${m.run_id}:${m.student_id}:${m.mark}`))));
}

/** Sends the kept marks one by one; stops at the first that cannot go (still offline). Refused marks are dropped. */
export async function deliverMarks(store: Store, send: (m: PendingMark) => Promise<"sent" | "refused" | "offline">) {
  const list = pendingMarks(store);
  const done: PendingMark[] = [];
  for (const m of list) {
    const result = await send(m);
    if (result === "offline") break;
    done.push(m);
  }
  if (done.length) forgetMarks(store, done);
  return pendingMarks(store).length;
}
