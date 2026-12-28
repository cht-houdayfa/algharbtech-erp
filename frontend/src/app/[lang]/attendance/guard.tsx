import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AttendanceTabs } from "@/components/attendance-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";

type Props<D> = {
  dict: Dictionary; locale: Locale; tab: "day" | "month" | "requests" | "import" | "employees" | "settings"; path: string;
  load: (key: string) => Promise<D>; render: (data: D) => ReactNode;
};

async function Loaded<D>({ dict, locale, load, render }: Props<D>) {
  await connection();
  const t = dict.attendance;
  const note = (message: string) => <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{message}</p></Card>;
  if (!odooConfigured()) return note(t.unavailable);
  const session = await requireSession(locale);
  let data: D;
  try {
    data = await load(session.key);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return (
        <Card className="bg-warning-100 ring-warning-100">
          <p className="text-sm text-warning-700">{t.noAccess}</p>
          <Link href={`/${locale}/clock`} className="mt-2 inline-block text-sm font-semibold text-brand-700 underline">{t.myClock}</Link>
        </Card>
      );
    }
    throw e;
  }
  return render(data);
}

/** The frame of an attendance page: title, tabs, and the data loaded as the signed-in manager. */
export function AttendancePage<D>(props: Props<D>) {
  const { dict, locale, tab, path } = props;
  return (
    <Shell locale={locale} dict={dict} active="attendance" path={path}>
      <AttendanceTabs dict={dict} locale={locale} active={tab} />
      <h1 className="text-2xl font-bold">{dict.attendance.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.attendance.intro[tab]}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Loaded {...props} />
      </Suspense>
    </Shell>
  );
}
