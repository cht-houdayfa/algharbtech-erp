import { describe, expect, it } from "vitest";
import { deviceLang, fill } from "../src/i18n";
import { markLocally, nextMark } from "../src/marks";
import { deliverMarks, keepMark, pendingMarks } from "../src/outbox";
import type { Pupil } from "../src/types";
import { schoolLabel, schoolOrigin } from "../src/school";

class Memory {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

describe("school address", () => {
  it("turns what the crew types into the school's https origin", () => {
    expect(schoolOrigin("alamal", "algharb.ma")).toBe("https://alamal.algharb.ma");
    expect(schoolOrigin("  AlAmal ", "algharb.ma")).toBe("https://alamal.algharb.ma");
    expect(schoolOrigin("alamal.algharb.ma")).toBe("https://alamal.algharb.ma");
    expect(schoolOrigin("https://alamal.algharb.ma/ar/crew")).toBe("https://alamal.algharb.ma");
    expect(schoolOrigin("http://10.0.2.2:3100")).toBe("http://10.0.2.2:3100");
    expect(schoolOrigin("http://localhost:3100/fr")).toBe("http://localhost:3100");
  });
  it("refuses plain http, credentials and junk", () => {
    for (const bad of ["", "http://alamal.algharb.ma", "https://user:pw@alamal.algharb.ma", "al amal", "javascript:alert(1)", "-x-", "https://localhost"]) {
      expect(schoolOrigin(bad, "algharb.ma"), bad).toBeNull();
    }
  });
  it("shows our schools by their name", () => {
    expect(schoolLabel("https://alamal.algharb.ma", "algharb.ma")).toBe("alamal");
    expect(schoolLabel("https://ecole.example.ma", "algharb.ma")).toBe("ecole.example.ma");
  });
});

describe("languages", () => {
  it("follows the phone when it is ar, fr or en", () => {
    expect(deviceLang(["fr-FR", "en"])).toBe("fr");
    expect(deviceLang(["de-DE", "en-GB"])).toBe("en");
    expect(deviceLang(["es"])).toBe("ar");
    expect(fill("{n} / {m}", { n: 1 })).toBe("1 / {m}");
  });
});

describe("marks kept offline", () => {
  it("keeps the newest mark of a pupil and sends them in order", async () => {
    const store = new Memory();
    keepMark(store, { run_id: 1, student_id: 7, mark: "boarded" });
    keepMark(store, { run_id: 1, student_id: 8, mark: "absent" });
    keepMark(store, { run_id: 1, student_id: 7, mark: null });
    expect(pendingMarks(store)).toEqual([{ run_id: 1, student_id: 8, mark: "absent" }, { run_id: 1, student_id: 7, mark: null }]);
    expect(await deliverMarks(store, async () => "offline")).toBe(2);
    const sent: number[] = [];
    expect(await deliverMarks(store, async (m) => { sent.push(m.student_id); return m.student_id === 8 ? "refused" : "sent"; })).toBe(0);
    expect(sent).toEqual([8, 7]);
  });
  it("survives a damaged store", () => {
    const store = new Memory();
    store.setItem("crew-marks", "{oops");
    expect(pendingMarks(store)).toEqual([]);
  });
});

describe("got on, got off", () => {
  const pupil: Pupil = { id: 1, name: "Adam", class_name: "CE2", stop_id: 3, guardian_name: "", guardian_phone: "", mark: null };
  const t1 = Date.UTC(2026, 11, 21, 6, 12) / 1000, t2 = Date.UTC(2026, 11, 21, 6, 57) / 1000;
  it("keeps the boarding time when the pupil gets off", () => {
    const on = markLocally(pupil, nextMark(pupil, "boarded"), t1);
    expect([on.mark, on.boarded_at, on.dropped_at]).toEqual(["boarded", "2026-12-21T06:12:00.000Z", null]);
    const off = markLocally(on, nextMark(on, "dropped"), t2);
    expect([off.mark, off.boarded_at, off.dropped_at]).toEqual(["dropped", "2026-12-21T06:12:00.000Z", "2026-12-21T06:57:00.000Z"]);
    // Tapping "off" again takes the drop-off back: the pupil is on the bus, boarded at the same time.
    expect(nextMark(off, "dropped")).toBe("boarded");
    const back = markLocally(off, "boarded", t2 + 60);
    expect([back.mark, back.boarded_at, back.dropped_at]).toEqual(["boarded", "2026-12-21T06:12:00.000Z", null]);
    // Absent clears both times; the same button again clears the mark.
    expect(markLocally(back, "absent", t2).boarded_at).toBeNull();
    expect(nextMark({ ...pupil, mark: "absent" }, "absent")).toBeNull();
  });
  it("keeps the time a mark was made with no network", () => {
    const store = new Memory();
    keepMark(store, { run_id: 1, student_id: 7, mark: "dropped", at: t2 });
    expect(pendingMarks(store)).toEqual([{ run_id: 1, student_id: 7, mark: "dropped", at: t2 }]);
  });
});
