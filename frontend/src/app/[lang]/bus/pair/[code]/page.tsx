import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/config";
import { validPairingCode } from "@/lib/bus-types";
import { PairHere } from "./pair-here";

type Params = Promise<{ code: string }>;

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Opened when a phone's camera reads the QR code the office shows: the crew app reads the code itself; in a browser,
 * the phone can be paired here and then works with the crew page. */
export default async function PairPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 p-4">
      <Suspense fallback={<div className="mx-auto h-64 max-w-md animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} />
      </Suspense>
    </main>
  );
}

async function View({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.bus;
  const { code } = await params;
  return (
    <div className="mx-auto max-w-md rounded-card bg-white p-6 text-center shadow-sm ring-1 ring-sand-200">
      <p className="text-4xl" aria-hidden>📱🚌</p>
      <h1 className="mt-2 text-lg font-semibold">{t.pairTitle}</h1>
      {validPairingCode(code) ? (
        <>
          <p className="mt-2 text-sm text-ink-700">{t.pairIntro}</p>
          <PairHere code={code} locale={locale} t={t} />
          <p className="mt-4 text-xs text-ink-500">{t.pairAppHint}</p>
        </>
      ) : <p className="mt-2 text-sm text-ink-700">{t.pairExpired}</p>}
    </div>
  );
}
