import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { logout } from "@/app/auth-actions";
import { InstallButton } from "@/components/pwa";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getClockInfo } from "@/lib/attendance";
import { OdooError } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { ClockApp } from "./clock-app";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** An employee's own clock page on their phone. */
export default async function ClockPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 pb-10">
      <Suspense fallback={<div className="m-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </main>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.clock;
  const session = await requireSession(locale);
  let info;
  let failure = "";
  try {
    info = await getClockInfo(session.key, locale);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    failure = e instanceof OdooError && e.status === 403 ? e.message : t.errors.unavailable;
  }
  return (
    <div className="mx-auto max-w-md">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-brand-700 px-4 py-3 text-white">
        <div>
          <p className="text-xs opacity-80"><bdi>{info?.company}</bdi></p>
          <h1 className="font-semibold"><bdi>{info?.name ?? session.name}</bdi></h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <Link href={`/${locale}/me`} className="rounded-lg px-2 py-1 hover:bg-white/10">{dict.app.myRequests}</Link>
          <InstallButton t={dict.pwa} className="hover:bg-white/10" />
          {locales.filter((l) => l !== locale).map((l) => (
            <Link key={l} href={`/${l}/clock`} className="rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{localeMeta[l].label}</Link>
          ))}
          <form action={logout}>
            <input type="hidden" name="lang" value={locale} />
            <button className="rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{dict.app.logout}</button>
          </form>
        </div>
      </header>
      {info ? <ClockApp info={info} locale={locale} t={t} />
        : <p className="m-4 rounded-card bg-white p-6 text-center text-sm ring-1 ring-sand-200">{failure}</p>}
    </div>
  );
}
