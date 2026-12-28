import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { OdooError } from "@/lib/odoo";
import { requireSession, type Session } from "@/lib/session";

/** The guardian's session; staff are sent back to their own dashboard. */
export async function parentSession(locale: Locale): Promise<Session> {
  const session = await requireSession(locale);
  if (session.area === "crew") redirect(`/${locale}/crew`);
  if (session.area === "me") redirect(`/${locale}/me`);
  if (!session.portal) redirect(`/${locale}`);
  return session;
}

/** Loads parents' data: login again on 401, a plain notice on 403. */
export async function load<T>(locale: Locale, notice: string, fetch: () => Promise<T>): Promise<{ data: T } | { denied: ReactNode }> {
  try {
    return { data: await fetch() };
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return { denied: <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{notice}</p></Card> };
    }
    throw e;
  }
}

export const termTone = (avg: number | null, scale = 20) => (avg === null ? "text-ink-500" : avg * 2 >= scale ? "text-success-700" : "text-danger-700");
