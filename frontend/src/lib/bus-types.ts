// Live school bus tracking (algharb_school_ma): types shared by the server and the pages in the browser.
import type { Direction } from "./school-query";

export type BusPosition = { lat: number; lon: number; accuracy: number | null; speed: number; at: string; age: number; stale: boolean };
export type BusRun = {
  id: number; trip_id: number; route_id: number; route_name: string; direction: Direction; bus_id: number; bus_name: string;
  driver: string; driver_phone: string; date: string; state: "running" | "done"; started_at: string | null; ended_at: string | null;
  position: BusPosition | null; riders: number; boarded: number; absent: number; stalled: boolean; started_by: string; ended_by: string;
  trail?: [number, number][];
};
export type CrewMember = {
  id: number; name: string; role: "driver" | "attendant"; phone: string; email: string; bus_id: number; bus_name: string;
  state: "none" | "invited" | "active"; login: string; last_login: string | null; sessions: number;
  invite?: { expires: string; sent_at: string | null } | null;
};
/** A position the crew app kept (seconds since 1970 for `at`), sent with others in one go. */
export type CrewPoint = { seq: number; at: number; lat: number; lon: number; accuracy: number | null; speed: number | null };
export type CrewMark = "boarded" | "dropped" | "absent";
export type CrewStop = { id: number; name: string; time: string; lat: number | null; lon: number | null };
/** time: the pupil's own time at their stop; skip: the family or the school said the pupil will not ride today;
 * changed: on this trip (or at this stop) today only, approved by the office, with the family's note. */
export type CrewPupil = { id: number; name: string; class_name: string; stop_id: number | null; guardian_name: string; guardian_phone: string;
  mark: CrewMark | null; time?: string; boarded_at?: string | null; dropped_at?: string | null; skip?: "family" | "school" | null; changed?: boolean; note?: string;
  health?: string[]; severe?: boolean; emergency_phone?: string };
export type CrewTrip = { id: number; route_name: string; direction: Direction; start: string; end: string; run: BusRun | null; stops: CrewStop[]; pupils: CrewPupil[] };
export type CrewInfo = { school: string; date: string; day_off?: string; bus: { id: number; name: string; plate: string; driver: string; attendant: string }; trips: CrewTrip[] };
export type LiveMap = { date: string; runs: BusRun[]; stops: { id: number; name: string; route_id: number; lat: number; lon: number }[] };
export type ParentLiveTrip = {
  child_id: number; child_name: string; direction: Direction; route: string; stop: string; stop_lat: number | null; stop_lon: number | null;
  start: string; end: string; state: "planned" | "running" | "done"; bus: string; driver_phone: string; position: BusPosition | null;
  distance: number | null; approach: "at_stop" | "near" | "far" | null; mark: CrewMark | null; mark_at: string | null; ended_at: string | null;
  /** When the child got on and got off the bus (ISO, UTC). */
  boarded_at?: string | null; dropped_at?: string | null;
  time?: string; skip?: boolean;
  /** Minutes until the bus reaches the child's stop (from its delay at the stops it passed, or its distance). */
  eta?: number | null; changed?: boolean;
};
export type ParentLive = { date: string; trips: ParentLiveTrip[] };

/** Operations the crew's phone can call (as the signed-in crew member), with the parameters each one takes. */
export const CREW_OPS = {
  info: [],
  start: ["trip_id"],
  ping: ["run_id", "lat", "lon", "accuracy", "speed"],
  /** at: when the pupil was ticked (seconds since 1970), for marks kept on a phone with no network. */
  mark: ["run_id", "student_id", "mark", "at"],
  /** Everyone still on the bus gets off (arrival at school). */
  drop_all: ["run_id", "at"],
  stop_here: ["run_id", "stop_id", "lat", "lon", "accuracy"],
  finish: ["run_id"],
  positions: ["run_id", "points"],
} as const;
/** Most positions one call may carry (the app sends what it kept while offline in several calls). */
export const MAX_POINTS = 200;
export type CrewOp = keyof typeof CREW_OPS;

export function isCrewOp(value: unknown): value is CrewOp {
  return typeof value === "string" && Object.hasOwn(CREW_OPS, value);
}

/** Only the parameters an operation takes, as numbers or a mark (nothing else reaches Odoo). */
export function crewParams(op: CrewOp, body: Record<string, unknown>): Record<string, number | string | null | CrewPoint[]> | null {
  const out: Record<string, number | string | null | CrewPoint[]> = {};
  for (const key of CREW_OPS[op] as readonly string[]) {
    const value = body[key];
    if (key === "points") {
      const points = crewPoints(value);
      if (!points) return null;
      out[key] = points;
      continue;
    }
    if (key === "mark") {
      if (value !== null && value !== "boarded" && value !== "dropped" && value !== "absent") return null;
      out[key] = value;
    } else if (value === null || value === undefined) {
      if (key === "accuracy" || key === "speed" || key === "at") out[key] = null;
      else return null;
    } else {
      const n = Number(value);
      if (!Number.isFinite(n)) return null;
      out[key] = n;
    }
  }
  return out;
}

/** The positions of a batch, each reduced to its known numeric fields; null when the batch is not a list of them. */
export function crewPoints(value: unknown): CrewPoint[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_POINTS) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const out: CrewPoint[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const p = item as Record<string, unknown>;
    const seq = num(p.seq), at = num(p.at), lat = num(p.lat), lon = num(p.lon);
    if (seq === null || !Number.isInteger(seq) || seq < 0 || at === null || lat === null || lon === null) return null;
    out.push({ seq, at, lat, lon, accuracy: num(p.accuracy), speed: num(p.speed) });
  }
  return out;
}
