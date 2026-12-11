import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getCrewInfo } from "@/lib/bus";
import { validCrewToken } from "@/lib/bus-types";
import { CrewApp } from "./crew-app";

type Params = Promise<{ token: string }>;

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The phone page of a bus's driver or attendant, opened from the bus's secret link (no login). */
export default async function CrewPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 pb-24">
      <Suspense fallback={<div className="m-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} />
      </Suspense>
    </main>
  );
}

async function View({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.bus;
  const { token } = await params;
  const reply = validCrewToken(token) ? await getCrewInfo(token, locale) : null;
  const langs = (
    <nav className="flex gap-1 text-sm">
      {locales.filter((l) => l !== locale).map((l) => (
        <Link key={l} href={`/${l}/bus/${token}`} className="rounded-lg px-2 py-1 text-ink-500 hover:bg-sand-100">{localeMeta[l].label}</Link>
      ))}
    </nav>
  );
  if (!reply?.ok) {
    return (
      <div className="mx-auto max-w-md p-4">
        <div className="mb-4 flex justify-end">{langs}</div>
        <div className="rounded-card bg-white p-6 text-center shadow-sm ring-1 ring-sand-200">
          <p className="text-4xl" aria-hidden>🚌</p>
          <h1 className="mt-2 text-lg font-semibold">{t.title}</h1>
          <p className="mt-2 text-sm text-ink-700">{reply === null && validCrewToken(token) ? t.unavailable : t.invalid}</p>
        </div>
      </div>
    );
  }
  const info = reply.result;
  return (
    <div className="mx-auto max-w-xl">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-brand-700 px-4 py-3 text-white">
        <div>
          <p className="text-xs opacity-80"><bdi>{info.school}</bdi></p>
          <h1 className="font-semibold">🚌 <bdi>{info.bus.name}</bdi>{info.bus.plate && <span className="ms-2 text-xs font-normal opacity-80" dir="ltr">{info.bus.plate}</span>}</h1>
        </div>
        <div className="[&_a]:text-white/80">{langs}</div>
      </header>
      <CrewApp info={info} token={token} locale={locale} t={t} directions={dict.school.transport.directions} />
    </div>
  );
}
