// Work done on the phone is kept here until the school's server has it: a teacher in a classroom without signal works
// as usual, and what they recorded is sent as soon as the connection is back (even after the app was closed). Only
// ids and marks are kept, and signing out clears them with the rest of the browser's storage.

export type SendResult = { ok: true; conflict: boolean } | { ok: false; retry: boolean; error: string };
export type OutboxItem = { requestId: string; lang: string; className: string; date: string; takenAt: number };

export type Outbox<T extends OutboxItem> = {
  key: string;
  pending(): T[];
  keep(item: T): void;
  forget(requestId: string): void;
  onChange(listener: () => void): () => void;
  deliver(item: T, send: (item: T) => Promise<SendResult>): Promise<SendResult | null>;
};

/** A store in localStorage under `key`. `replaces(old, item)`: an unsent older item the new one replaces. */
export function makeOutbox<T extends OutboxItem>(key: string, replaces: (old: T, item: T) => boolean = () => false): Outbox<T> {
  const inFlight = new Set<string>();
  const pending = (): T[] => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  };
  const save = (items: T[]) => {
    try {
      localStorage.setItem(key, JSON.stringify(items));
    } catch { /* storage full or off: the item is still being sent from the open page */ }
    window.dispatchEvent(new Event(key));
  };
  const forget = (requestId: string) => save(pending().filter((r) => r.requestId !== requestId));
  return {
    key,
    pending,
    forget,
    keep: (item) => save([...pending().filter((r) => !replaces(r, item)), item]),
    onChange(listener) {
      const storage = (e: StorageEvent) => e.key === key && listener();
      window.addEventListener(key, listener);
      window.addEventListener("storage", storage);
      return () => {
        window.removeEventListener(key, listener);
        window.removeEventListener("storage", storage);
      };
    },
    /** Sends one kept item (once at a time); forgets it once the server answered for good. Null while it is already
     * being sent or the connection is still missing. */
    async deliver(item, send) {
      if (inFlight.has(item.requestId)) return null;
      inFlight.add(item.requestId);
      try {
        const res = await send(item);
        if (res.ok || !res.retry) forget(item.requestId);
        return res;
      } catch {
        return null; // no connection: stays kept, sent again later
      } finally {
        inFlight.delete(item.requestId);
      }
    },
  };
}

export function newRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
