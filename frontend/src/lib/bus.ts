import "server-only";
import type { Locale } from "@/i18n/config";
import type { CrewDevice, CrewInfo, CrewOp, CrewPaired, LiveMap } from "./bus-types";
import { odoo, odooConfigured, odooUrl } from "./odoo";
import { currentDb, routeHeaders } from "./tenant";

// Live school bus tracking: the crew's phone (public, the bus's secret link) and the office's map.

export type CrewReply<T> = { ok: true; result: T } | { ok: false; error: string; message?: string };

/** A call of the crew's phone; the school is the database the address points to. */
export async function crewCall<T>(op: CrewOp, token: string, params: Record<string, unknown>, lang: Locale): Promise<CrewReply<T> | null> {
  if (!odooConfigured()) return null;
  try {
    const res = await fetch(odooUrl(`/algharb/school/bus/${op}`), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...routeHeaders(await currentDb()) },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { ...params, token, lang } }),
      cache: "no-store",
    });
    const reply = (await res.json()) as { result?: CrewReply<T> };
    return reply.result ?? null;
  } catch {
    return null;
  }
}

/** Pairs the crew app with a bus from the QR code's single-use code: the app keeps the key it gets back. */
export async function crewPair(code: string, name: string, platform: string, lang: Locale): Promise<CrewReply<CrewPaired> | null> {
  if (!odooConfigured()) return null;
  try {
    const res = await fetch(odooUrl("/algharb/school/bus/pair"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...routeHeaders(await currentDb()) },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { code, name, platform, lang } }),
      cache: "no-store",
    });
    const reply = (await res.json()) as { result?: CrewReply<CrewPaired> };
    return reply.result ?? null;
  } catch {
    return null;
  }
}

export const getCrewInfo = (token: string, lang: Locale) => crewCall<CrewInfo>("info", token, {}, lang);

const M = "algharb.student";
export const getLiveMap = (locale: Locale, key: string) => odoo<LiveMap>(key, M, "algharb_school_live", {}, locale);
export const getCrewDevices = (locale: Locale, key: string) => odoo<CrewDevice[]>(key, M, "algharb_school_bus_devices", {}, locale);
