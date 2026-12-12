// Rolls taken on the phone are kept here until the school's server has them: a teacher in a classroom without signal
// takes the roll as usual, and it is sent as soon as the connection is back (even after the app was closed). Only the
// pupils' ids and marks are kept, and signing out clears them with the rest of the browser's storage.

export type RollLine = { student_id: number; status: "present" | "absent" | "late"; justified: boolean; reason: string };
export type RollItem = {
  requestId: string; lang: string; classId: number; className: string; date: string; takenAt: number; lines: RollLine[];
};
export type RollSendResult = { ok: true; conflict: boolean } | { ok: false; retry: boolean; error: string };

const KEY = "roll-outbox";
const EVENT = "roll-outbox";
const inFlight = new Set<string>();

export function pendingRolls(): RollItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function save(items: RollItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch { /* storage full or off: the roll is still being sent from the open page */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Keeps the roll until it is sent; a newer roll of the same class and day replaces an unsent older one. */
export function keepRoll(item: RollItem) {
  save([...pendingRolls().filter((r) => !(r.classId === item.classId && r.date === item.date)), item]);
}

export function forgetRoll(requestId: string) {
  save(pendingRolls().filter((r) => r.requestId !== requestId));
}

export function onRollsChange(listener: () => void) {
  const storage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", storage);
  };
}

/** Sends one kept roll (once at a time); forgets it once the server answered for good. Null while it is already
 * being sent or the connection is still missing. */
export async function deliverRoll(item: RollItem, send: (item: RollItem) => Promise<RollSendResult>): Promise<RollSendResult | null> {
  if (inFlight.has(item.requestId)) return null;
  inFlight.add(item.requestId);
  try {
    const res = await send(item);
    if (res.ok || !res.retry) forgetRoll(item.requestId);
    return res;
  } catch {
    return null; // no connection: stays kept, sent again later
  } finally {
    inFlight.delete(item.requestId);
  }
}

export function newRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
