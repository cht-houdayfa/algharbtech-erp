import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { OdooError } from "@/lib/odoo";
import { getSession } from "@/lib/session";

/** Loads school data as the user: login again on 401, the staff-only notice on 403.
 * Teachers who are not office staff are sent to their own area, unless the page is part of it; a bus's crew to theirs. */
export async function guarded<T>(locale: Locale, noAccess: string, load: () => Promise<T>, area?: "teacher"): Promise<{ data: T } | { denied: ReactNode }> {
  const own = (await getSession())?.area;
  if (own === "crew") redirect(`/${locale}/crew`);
  if (area !== "teacher" && own === "teacher") redirect(`/${locale}/teacher`);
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

/** After a reminder run, from `?done=reminded&sent=&skipped=&recent=&noemail=`. */
export function RemindedNote({ t, sp }: { t: Dictionary["school"]; sp: Record<string, string | string[] | undefined> }) {
  if (sp.done !== "reminded") return null;
  const n = (k: string) => String(Number(str(sp[k])) || 0);
  const noEmail = str(sp.noemail);
  return (
    <p role="status" className="mb-5 rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">
      {t.remind.sent.replace("{n}", n("sent"))}
      {Number(n("skipped")) > 0 && <> {t.remind.skipped.replace("{n}", n("skipped"))}</>}
      {Number(n("recent")) > 0 && <> {t.remind.recent.replace("{n}", n("recent"))}</>}
      {noEmail && <span className="mt-1 block text-warning-700">{t.remind.noEmail} {noEmail}</span>}
    </p>
  );
}

export const NeedOdoo = ({ t }: { t: Dictionary["school"] }) => <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
export type Search = Promise<Record<string, string | string[] | undefined>>;
export const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
