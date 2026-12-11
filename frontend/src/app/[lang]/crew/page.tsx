import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { logout } from "@/app/auth-actions";
import { InstallButton } from "@/components/pwa";
import { getCrewInfo } from "@/lib/bus";
import { OdooError } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CrewApp } from "./crew-app";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The crew's area: the signed-in driver or attendant's bus and its trips of the day. */
export default async function CrewPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 pb-24">
      <Suspense fallback={<div className="m-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </main>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.bus;
  const session = await requireSession(locale);
  if (session.area !== "crew") redirect(`/${locale}`);
  let info;
  let failure = "";
  try {
    info = await getCrewInfo(session.key, locale);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    failure = e instanceof OdooError && e.status === 403 ? e.message : t.unavailable;
  }
  const bar = (
    <div className="flex flex-wrap items-center justify-end gap-1 text-sm">
      <InstallButton t={dict.pwa} className="hover:bg-white/10" />
      {locales.filter((l) => l !== locale).map((l) => (
        <Link key={l} href={`/${l}/crew`} className="rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{localeMeta[l].label}</Link>
      ))}
      <form action={logout}>
        <input type="hidden" name="lang" value={locale} />
        <button className="whitespace-nowrap rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{dict.app.logout}</button>
      </form>
    </div>
  );
  if (!info) {
    return (
      <div className="mx-auto max-w-xl">
        <header className="flex items-center justify-between gap-3 bg-brand-700 px-4 py-3 text-white">
          <h1 className="font-semibold">🚌 {t.title}</h1>{bar}
        </header>
        <div className="m-4 rounded-card bg-white p-6 text-center shadow-sm ring-1 ring-sand-200">
          <p className="text-sm text-ink-700">{failure}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-xl">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-brand-700 px-4 py-3 text-white">
        <div>
          <p className="text-xs opacity-80"><bdi>{info.school}</bdi> · <bdi>{session.name}</bdi></p>
          <h1 className="inline-flex flex-wrap items-baseline gap-x-2 font-semibold"><span>🚌 <bdi>{info.bus.name}</bdi></span>{info.bus.plate && <span className="text-xs font-normal opacity-80" dir="ltr">{info.bus.plate}</span>}</h1>
        </div>
        {bar}
      </header>
      <CrewApp info={info} locale={locale} t={t} directions={dict.school.transport.directions} />
    </div>
  );
}
