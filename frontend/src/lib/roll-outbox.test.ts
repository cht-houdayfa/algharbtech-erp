import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliverRoll, forgetRoll, keepRoll, pendingRolls, type RollItem } from "./roll-outbox";

// A minimal browser: localStorage and window events.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
vi.stubGlobal("window", new EventTarget());

const item = (requestId: string, classId = 1, date = "2026-12-11"): RollItem => ({
  requestId, lang: "ar", classId, className: "CE1-A", date, takenAt: 1, lines: [{ student_id: 5, status: "absent", justified: false, reason: "" }],
});

describe("roll outbox", () => {
  beforeEach(() => store.clear());

  it("keeps one roll per class and day, the newest", () => {
    keepRoll(item("a"));
    keepRoll(item("b", 2));
    keepRoll(item("c"));
    expect(pendingRolls().map((r) => r.requestId)).toEqual(["b", "c"]);
    forgetRoll("b");
    expect(pendingRolls().map((r) => r.requestId)).toEqual(["c"]);
  });

  it("forgets a roll once sent or refused for good, keeps it while the connection is missing", async () => {
    keepRoll(item("ok"));
    keepRoll(item("net", 2));
    keepRoll(item("no", 3));
    keepRoll(item("down", 4));
    await deliverRoll(item("ok"), async () => ({ ok: true, conflict: false }));
    await deliverRoll(item("net", 2), async () => ({ ok: false, retry: true, error: "network" }));
    await deliverRoll(item("no", 3), async () => ({ ok: false, retry: false, error: "refused" }));
    expect(await deliverRoll(item("down", 4), async () => { throw new TypeError("Failed to fetch"); })).toBeNull();
    expect(pendingRolls().map((r) => r.requestId)).toEqual(["net", "down"]);
  });

  it("sends the same roll once at a time", async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const send = () => { calls++; return new Promise<{ ok: true; conflict: false }>((r) => { release = () => r({ ok: true, conflict: false }); }); };
    const first = deliverRoll(item("x"), send);
    expect(await deliverRoll(item("x"), send)).toBeNull();
    release();
    await first;
    expect(calls).toBe(1);
  });

  it("survives broken storage", () => {
    store.set("roll-outbox", "{not json");
    expect(pendingRolls()).toEqual([]);
  });
});
