// Observations noted during a lesson, kept until the school's server has them (see outbox.ts). Each sending adds to
// the lesson's observations, so none replaces another.
import { makeOutbox, type OutboxItem } from "./outbox";

export type ObsLine = { student_id: number; category_id: number; note: string; inform: boolean };
export type ObsItem = OutboxItem & { classId: number; subjectId: number | null; lines: ObsLine[] };

export const obsOutbox = makeOutbox<ObsItem>("obs-outbox");
