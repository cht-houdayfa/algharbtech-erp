// Rolls taken on the phone, kept until the school's server has them (see outbox.ts).
import { makeOutbox, type SendResult } from "./outbox";

export { newRequestId } from "./outbox";
export type RollLine = { student_id: number; status: "present" | "absent" | "late"; justified: boolean; reason: string };
export type RollItem = {
  requestId: string; lang: string; classId: number; className: string; date: string; takenAt: number; lines: RollLine[];
};
export type RollSendResult = SendResult;

/** A newer roll of the same class and day replaces an unsent older one. */
export const rollOutbox = makeOutbox<RollItem>("roll-outbox", (old, item) => old.classId === item.classId && old.date === item.date);
export const pendingRolls = rollOutbox.pending;
export const keepRoll = rollOutbox.keep;
export const forgetRoll = rollOutbox.forget;
export const onRollsChange = rollOutbox.onChange;
export const deliverRoll = rollOutbox.deliver;
