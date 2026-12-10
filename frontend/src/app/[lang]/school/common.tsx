import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { OdooError } from "@/lib/odoo";

/** Loads school data as the user: login again on 401, the staff-only notice on 403. */
export async function guarded<T>(locale: Locale, noAccess: string, load: () => Promise<T>): Promise<{ data: T } | { denied: ReactNode }> {
  try {
    return { data: await load() };
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return { denied: <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{noAccess}</p></Card> };
    }
    throw e;
  }
}

/** The green note after an action, from `?done=`. */
export function DoneNote({ t, done, extra }: { t: Dictionary["school"]; done?: string | string[]; extra?: ReactNode }) {
  const key = typeof done === "string" ? done : "";
  const text = (t.done as Record<string, string>)[key];
  if (!text) return null;
  return <p role="status" className="mb-5 rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">{text}{extra}</p>;
}

export const NeedOdoo = ({ t }: { t: Dictionary["school"] }) => <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
export type Search = Promise<Record<string, string | string[] | undefined>>;
export const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
