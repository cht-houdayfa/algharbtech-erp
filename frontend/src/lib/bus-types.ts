// Live school bus tracking (algharb_school_ma): types shared by the server and the pages in the browser.
import type { Direction } from "./school-query";

export type BusPosition = { lat: number; lon: number; accuracy: number | null; speed: number; at: string; age: number; stale: boolean };
export type BusRun = {
  id: number; trip_id: number; route_id: number; route_name: string; direction: Direction; bus_id: number; bus_name: string;
  driver: string; driver_phone: string; date: string; state: "running" | "done"; started_at: string | null; ended_at: string | null;
  position: BusPosition | null; riders: number; boarded: number; absent: number; trail?: [number, number][];
};
export type CrewMark = "boarded" | "dropped" | "absent";
export type CrewStop = { id: number; name: string; time: string; lat: number | null; lon: number | null };
export type CrewPupil = { id: number; name: string; class_name: string; stop_id: number | null; guardian_name: string; guardian_phone: string; mark: CrewMark | null };
export type CrewTrip = { id: number; route_name: string; direction: Direction; start: string; end: string; run: BusRun | null; stops: CrewStop[]; pupils: CrewPupil[] };
export type CrewInfo = { school: string; date: string; bus: { id: number; name: string; plate: string; driver: string; attendant: string }; trips: CrewTrip[] };
export type LiveMap = { date: string; runs: BusRun[]; stops: { id: number; name: string; route_id: number; lat: number; lon: number }[] };
export type ParentLiveTrip = {
  child_id: number; child_name: string; direction: Direction; route: string; stop: string; stop_lat: number | null; stop_lon: number | null;
  start: string; end: string; state: "planned" | "running" | "done"; bus: string; driver_phone: string; position: BusPosition | null;
  distance: number | null; approach: "at_stop" | "near" | "far" | null; mark: CrewMark | null; mark_at: string | null; ended_at: string | null;
};
export type ParentLive = { date: string; trips: ParentLiveTrip[] };

/** Operations the crew's phone can call, with the parameters each one takes besides the link. */
export const CREW_OPS = {
  info: [],
  start: ["trip_id"],
  ping: ["run_id", "lat", "lon", "accuracy", "speed"],
  mark: ["run_id", "student_id", "mark"],
  stop_here: ["run_id", "stop_id", "lat", "lon", "accuracy"],
  finish: ["run_id"],
} as const;
export type CrewOp = keyof typeof CREW_OPS;

export function isCrewOp(value: unknown): value is CrewOp {
  return typeof value === "string" && Object.hasOwn(CREW_OPS, value);
}

/** A crew link's secret: URL-safe, as Odoo makes them (32 characters). */
export function validCrewToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(value);
}

/** Only the parameters an operation takes, as numbers or a mark (nothing else reaches Odoo). */
export function crewParams(op: CrewOp, body: Record<string, unknown>): Record<string, number | string | null> | null {
  const out: Record<string, number | string | null> = {};
  for (const key of CREW_OPS[op] as readonly string[]) {
    const value = body[key];
    if (key === "mark") {
      if (value !== null && value !== "boarded" && value !== "dropped" && value !== "absent") return null;
      out[key] = value;
    } else if (value === null || value === undefined) {
      if (key === "accuracy" || key === "speed") out[key] = null;
      else return null;
    } else {
      const n = Number(value);
      if (!Number.isFinite(n)) return null;
      out[key] = n;
    }
  }
  return out;
}
