// Competency ratings made on the phone, kept until the school's server has them (see outbox.ts). Odoo keeps the newest
// rating of each pupil and competency, so sendings never need to replace one another.
import { makeOutbox, type OutboxItem } from "./outbox";

export type CompLine = { student_id: number; competency_id: number; level: "" | "1" | "2" | "3" };
export type CompItem = OutboxItem & { classId: number; subjectId: number; term: "1" | "2"; lines: CompLine[] };

export const compOutbox = makeOutbox<CompItem>("comp-outbox");
