"use server";

import { isLocale } from "@/i18n/config";
import type { ObsItem } from "@/lib/obs-outbox";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import type { SendResult } from "@/lib/outbox";
import { getSession } from "@/lib/session";

const M = "algharb.student";

/** Sends observations kept on the phone. Odoo applies a sending once; refusals other than a lost connection are
 * final, so the phone stops retrying. */
export async function sendObservations(item: ObsItem): Promise<SendResult> {
  const lang = isLocale(item.lang) ? item.lang : undefined;
  if (!lang || !Number.isInteger(item.classId) || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) return { ok: false, retry: false, error: "generic" };
  if (!odooConfigured()) return { ok: false, retry: false, error: "demo" };
  const session = await getSession();
  if (!session) return { ok: false, retry: true, error: "session" };
  const items = (Array.isArray(item.lines) ? item.lines : []).slice(0, 300).map((l) => ({
    student_id: Number(l.student_id) || 0, category_id: Number(l.category_id) || 0,
    note: String(l.note ?? "").trim().slice(0, 200), inform: Boolean(l.inform),
  }));
  try {
    await odoo(session.key, M, "algharb_school_obs_save", {
      class_id: item.classId, subject_id: Number(item.subjectId) || false, date: item.date, items,
      request_id: String(item.requestId).slice(0, 64), taken_at: Number(item.takenAt) || null,
    }, lang);
    return { ok: true, conflict: false };
  } catch (e) {
    if (e instanceof OdooError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) {
      return { ok: false, retry: false, error: e.message };
    }
    return { ok: false, retry: true, error: e instanceof OdooError && e.status === 401 ? "session" : "network" };
  }
}

/** Removes one saved observation (a teacher: their own, today). */
export async function deleteObservation(lang: string, obsId: number): Promise<{ ok: boolean; error?: string }> {
  if (!isLocale(lang) || !Number.isInteger(obsId) || !odooConfigured()) return { ok: false, error: "generic" };
  const session = await getSession();
  if (!session) return { ok: false, error: "session" };
  try {
    await odoo(session.key, M, "algharb_school_obs_delete", { obs_id: obsId }, lang);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "generic" };
  }
}
