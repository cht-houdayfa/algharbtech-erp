// What the school's server sends the crew (see frontend/src/lib/bus-types.ts).
export type Direction = "to_school" | "home";
export type Mark = "boarded" | "dropped" | "absent";
export type Run = { id: number; state: "running" | "done" };
export type Stop = { id: number; name: string; time: string; lat: number | null; lon: number | null };
export type Pupil = { id: number; name: string; class_name: string; stop_id: number | null; guardian_name: string; guardian_phone: string; mark: Mark | null };
export type Trip = { id: number; route_name: string; direction: Direction; start: string; end: string; run: Run | null; stops: Stop[]; pupils: Pupil[] };
export type Info = { school: string; date: string; bus: { id: number; name: string; plate: string; driver: string; attendant: string }; trips: Trip[] };
