// What the school's server sends the crew (see frontend/src/lib/bus-types.ts).
export type Direction = "to_school" | "home";
export type Mark = "boarded" | "dropped" | "absent";
export type Run = { id: number; state: "running" | "done" };
export type Stop = { id: number; name: string; time: string; lat: number | null; lon: number | null };
export type Pupil = { id: number; name: string; class_name: string; stop_id: number | null; guardian_name: string; guardian_phone: string; mark: Mark | null;
  /** The pupil's own time at their stop; skip: the family or the school said the pupil will not ride today. */
  time?: string; skip?: "family" | "school" | null;
  /** When the pupil got on and got off this trip (ISO, UTC). */
  boarded_at?: string | null; dropped_at?: string | null;
  /** On this trip or at this stop today only (approved by the school), with the family's note. */
  changed?: boolean; note?: string;
  /** What the crew must know (allergy, asthma…), only when the family agreed to share it, and who to call first. */
  health?: string[]; severe?: boolean; emergency_phone?: string };
export type Trip = { id: number; route_name: string; direction: Direction; start: string; end: string; run: Run | null; stops: Stop[]; pupils: Pupil[] };
export type Info = { school: string; date: string; day_off?: string; bus: { id: number; name: string; plate: string; driver: string; attendant: string }; trips: Trip[] };
