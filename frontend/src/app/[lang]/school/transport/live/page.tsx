import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getCrew, getLiveMap } from "@/lib/bus";
import { odooConfigured } from "@/lib/odoo";
import { getTransport } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { CrewForm, CrewRow } from "./crew-panel";
import { LivePanel } from "./live-panel";

export default async function LivePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/transport/live">
      <SchoolTabs dict={dict} locale={locale} active="transport" />
      <Link href={`/${locale}/school/transport`} className="text-sm text-brand-700 hover:underline">{t.transport.allRoutes}</Link>
      <h1 className="mt-1 text-2xl font-bold">{dict.bus.liveTitle}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.bus.liveIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const b = dict.bus;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, async () => {
    const [live, transport, crew] = await Promise.all([getLiveMap(locale, key), getTransport(locale, key), getCrew(locale, key)]);
    return { live, buses: transport.buses.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name })), crew };
  });
  if ("denied" in res) return res.denied;
  const { live, buses, crew } = res.data;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <LivePanel initial={live} locale={locale} t={b} directions={t.transport.directions} />
      <Card>
        <h2 id="crew" className="scroll-mt-4 text-lg font-semibold">{b.crewTitle}</h2>
        <p className="mb-2 mt-1 max-w-3xl text-sm text-ink-500">{b.crewHelp}</p>
        {buses.length === 0 ? <p className="text-sm text-ink-500">{t.transport.noBuses}</p> : (
          <>
            {crew.length === 0 ? <p className="py-3 text-sm text-ink-500">{b.noCrew}</p> : (
              <ul className="flex flex-col divide-y divide-sand-200">
                {crew.map((m) => <CrewRow key={m.id} m={m} t={t} b={b} s={dict.share} locale={locale} buses={buses} />)}
              </ul>
            )}
            <div className="mt-4 border-t border-sand-200 pt-4">
              <h3 className="mb-3 font-semibold">{b.crewAdd}</h3>
              <CrewForm t={t} b={b} locale={locale} buses={buses} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
