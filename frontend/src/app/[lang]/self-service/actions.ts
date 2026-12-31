"use server";

import { isLocale } from "@/i18n/config";
import { odoo } from "@/lib/odoo";
import { getSession } from "@/lib/session";

/** The first employees matching a name; Odoo checks that the person asking runs human resources. */
export async function findPeople(lang: string, q: string, exclude: number) {
  const session = isLocale(lang) ? await getSession() : null;
  if (!session || !isLocale(lang)) return [];
  return odoo<{ id: number; name: string; job: string }[]>(session.key, "algharb.self", "algharb_hr_people",
    { q: String(q).slice(0, 100), exclude_id: Number(exclude) || false }, lang).catch(() => []);
}
