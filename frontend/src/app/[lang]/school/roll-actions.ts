"use server";

import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import type { RollItem, RollSendResult } from "@/lib/roll-outbox";
import { getSession } from "@/lib/session";

/** Sends a roll kept on the phone (taken with or without signal). Odoo applies a sending once and never puts an older
 * roll over a newer one; refusals other than a lost connection are final, so the phone stops retrying. */
export async function sendRoll(item: RollItem): Promise<RollSendResult> {
  const lang = isLocale(item.lang) ? item.lang : undefined;
  if (!lang || !Number.isInteger(item.classId) || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) return { ok: false, retry: false, error: "generic" };
  if (!odooConfigured()) return { ok: false, retry: false, error: "demo" };
  const session = await getSession();
  if (!session) return { ok: false, retry: true, error: "session" };
  const lines = (Array.isArray(item.lines) ? item.lines : []).slice(0, 200).map((l) => ({
    student_id: Number(l.student_id) || 0, status: ["present", "absent", "late"].includes(l.status) ? l.status : "present",
    justified: Boolean(l.justified), reason: String(l.reason ?? "").slice(0, 128),
  }));
  try {
    const res = await odoo<{ conflict?: boolean }>(session.key, "algharb.student", "algharb_school_roll_save", {
      class_id: item.classId, date: item.date, lines, request_id: String(item.requestId).slice(0, 64), taken_at: Number(item.takenAt) || null,
    }, lang);
    return { ok: true, conflict: Boolean(res.conflict) };
  } catch (e) {
    if (e instanceof OdooError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) {
      return { ok: false, retry: false, error: e.message };
    }
    return { ok: false, retry: true, error: e instanceof OdooError && e.status === 401 ? "session" : "network" };
  }
}
