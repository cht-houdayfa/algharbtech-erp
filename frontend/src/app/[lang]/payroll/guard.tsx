import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { OdooError } from "@/lib/odoo";

/** Loads payroll data as the user: login again on 401, the HR-only notice on 403. */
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
