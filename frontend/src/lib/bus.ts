import "server-only";
import type { Locale } from "@/i18n/config";
import type { CrewInfo, CrewMember, CrewOp, LiveMap } from "./bus-types";
import { odoo } from "./odoo";

// Live school bus tracking: the crew's area (their own account) and the office's map.

/** A call of the signed-in crew member: Odoo limits it to their bus. */
export const crewCall = <T>(key: string, op: CrewOp, params: Record<string, unknown>, locale: Locale) =>
  odoo<T>(key, "algharb.school.crew.app", `algharb_crew_${op}`, params, locale);

export const getCrewInfo = (key: string, locale: Locale) => crewCall<CrewInfo>(key, "info", {}, locale);

const M = "algharb.student";
export const getLiveMap = (locale: Locale, key: string) => odoo<LiveMap>(key, M, "algharb_school_live", {}, locale);
export const getCrew = (locale: Locale, key: string) => odoo<CrewMember[]>(key, M, "algharb_school_crew", {}, locale);
