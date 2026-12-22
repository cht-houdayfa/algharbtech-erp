// What a tap on a pupil's button does on the phone, before (or without) the school's server answering.
import type { Mark, Pupil } from "./types";

/** The mark a tap gives: the same button again takes it back (a drop-off taken back leaves the pupil on the bus). */
export function nextMark(p: Pupil, value: Mark): Mark | null {
  if (p.mark !== value) return value;
  return value === "dropped" && p.boarded_at ? "boarded" : null;
}

/** The pupil right after a tap at `at` (seconds since 1970): the time they got on and the time they got off are kept
 * apart, as the school's server keeps them. */
export function markLocally(p: Pupil, mark: Mark | null, at: number): Pupil {
  const iso = new Date(at * 1000).toISOString();
  if (!mark || mark === "absent") return { ...p, mark, boarded_at: null, dropped_at: null };
  if (mark === "boarded") {
    const kept = p.mark === "boarded" || p.mark === "dropped" ? p.boarded_at : null;
    return { ...p, mark, boarded_at: kept ?? iso, dropped_at: null };
  }
  return { ...p, mark, dropped_at: p.mark === "dropped" && p.dropped_at ? p.dropped_at : iso };
}
