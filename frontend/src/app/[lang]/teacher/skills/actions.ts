"use server";

import { isLocale } from "@/i18n/config";
import type { CompItem } from "@/lib/comp-outbox";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import type { SendResult } from "@/lib/outbox";
import { getSession } from "@/lib/session";

/** Sends competency ratings kept on the phone; Odoo keeps the newest rating of each pupil and competency. Refusals other
 * than a lost connection are final, so the phone stops retrying. */
export async function sendRatings(item: CompItem): Promise<SendResult> {
  const lang = isLocale(item.lang) ? item.lang : undefined;
  if (!lang || !Number.isInteger(item.classId) || !Number.isInteger(item.subjectId) || !["1", "2"].includes(item.term)) {
    return { ok: false, retry: false, error: "generic" };
  }
  if (!odooConfigured()) return { ok: false, retry: false, error: "demo" };
  const session = await getSession();
  if (!session) return { ok: false, retry: true, error: "session" };
  const items = (Array.isArray(item.lines) ? item.lines : []).slice(0, 2000).map((l) => ({
    student_id: Number(l.student_id) || 0, competency_id: Number(l.competency_id) || 0,
    level: ["1", "2", "3"].includes(l.level) ? l.level : "",
  }));
  try {
    const res = await odoo<{ skipped?: number }>(session.key, "algharb.student", "algharb_school_comp_rate", {
      class_id: item.classId, subject_id: item.subjectId, term: item.term, items, taken_at: Number(item.takenAt) || null,
    }, lang);
    return { ok: true, conflict: Boolean(res.skipped) };
  } catch (e) {
    if (e instanceof OdooError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) {
      return { ok: false, retry: false, error: e.message };
    }
    return { ok: false, retry: true, error: e instanceof OdooError && e.status === 401 ? "session" : "network" };
  }
}
