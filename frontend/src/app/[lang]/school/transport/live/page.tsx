import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { CopyLink } from "@/components/copy-link";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getCrewDevices, getLiveMap } from "@/lib/bus";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getTransport } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { LivePanel, PairPhone, PhoneRow, RenewLink } from "./live-panel";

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
    const [live, transport, phones] = await Promise.all([getLiveMap(locale, key), getTransport(locale, key), getCrewDevices(locale, key)]);
    const buses = transport.buses.filter((x) => x.active);
    const links = await Promise.all(buses.map((x) =>
      odoo<{ bus_id: number; token: string }>(key, "algharb.student", "algharb_school_bus_link", { bus_id: x.id }, locale)));
    return { live, buses, links, phones };
  });
  if ("denied" in res) return res.denied;
  const { live, buses, links, phones } = res.data;
  const base = await requestBaseUrl();
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <LivePanel initial={live} locale={locale} t={b} directions={t.transport.directions} />
      <Card>
        <h2 className="text-lg font-semibold">{b.phonesTitle}</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{b.phonesHelp}</p>
        {buses.length === 0 ? <p className="text-sm text-ink-500">{t.transport.noBuses}</p> : (
          <ul className="flex flex-col divide-y divide-sand-200">
            {buses.map((bus) => {
              const mine = phones.filter((d) => d.bus_id === bus.id);
              return (
                <li key={bus.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-start">
                  <span className="min-w-40 font-medium"><bdi>{bus.name}</bdi></span>
                  <div className="flex-1">
                    {mine.length === 0 ? <p className="text-sm text-ink-500">{b.noPhones}</p> : (
                      <ul className="flex flex-col gap-2">{mine.map((d) => <PhoneRow key={d.id} d={d} t={t} b={b} locale={locale} />)}</ul>
                    )}
                  </div>
                  <PairPhone t={t} b={b} locale={locale} bus={bus.id} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">{b.linksTitle}</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{b.linksHelp}</p>
        {buses.length === 0 ? <p className="text-sm text-ink-500">{t.transport.noBuses}</p> : (
          <ul className="flex flex-col divide-y divide-sand-200">
            {buses.map((bus, i) => (
              <li key={bus.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center">
                <span className="min-w-40 font-medium"><bdi>{bus.name}</bdi>{bus.driver && <span className="ms-2 text-sm font-normal text-ink-500"><bdi>{bus.driver}</bdi></span>}</span>
                <div className="flex-1"><CopyLink url={`${base}/${locale}/bus/${links[i].token}`} label={b.copy} copied={b.copied} /></div>
                <RenewLink t={t} b={b} locale={locale} bus={bus.id} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
