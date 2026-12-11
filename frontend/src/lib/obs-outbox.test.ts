import { beforeEach, describe, expect, it, vi } from "vitest";
import { obsOutbox, type ObsItem } from "./obs-outbox";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
vi.stubGlobal("window", new EventTarget());

const item = (requestId: string): ObsItem => ({
  requestId, lang: "fr", classId: 1, className: "CE1-A", subjectId: 2, date: "2026-12-11", takenAt: 1,
  lines: [{ student_id: 5, category_id: 1, note: "", inform: false }],
});

describe("observations outbox", () => {
  beforeEach(() => store.clear());

  it("keeps every sending of the same lesson (they add up)", () => {
    obsOutbox.keep(item("a"));
    obsOutbox.keep(item("b"));
    expect(obsOutbox.pending().map((r) => r.requestId)).toEqual(["a", "b"]);
  });

  it("keeps a sending while the connection is missing and forgets it once sent", async () => {
    obsOutbox.keep(item("a"));
    expect(await obsOutbox.deliver(item("a"), async () => { throw new TypeError("Failed to fetch"); })).toBeNull();
    expect(obsOutbox.pending()).toHaveLength(1);
    await obsOutbox.deliver(item("a"), async () => ({ ok: true, conflict: false }));
    expect(obsOutbox.pending()).toHaveLength(0);
  });

  it("is stored apart from the rolls", () => {
    obsOutbox.keep(item("a"));
    expect([...store.keys()]).toEqual(["obs-outbox"]);
  });
});
