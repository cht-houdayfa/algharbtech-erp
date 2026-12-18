import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { DIRECTIONS, weekdayName } from "@/lib/school-query";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getParentBusLive, getParentServices } from "@/lib/parent";
import { BusLive } from "./bus-live";
import { ParentRideBack, ParentRideSkipForm } from "./ride-skip";
import { ParentDoorForm, ParentRideChangeCancel, ParentRideChangeForm } from "./ride-change";
import { DoneNote, str, type Search } from "../../school/common";
import { load, parentSession } from "../common";

export default async function ParentServicesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="services" path="/services">
      <h1 className="text-2xl font-bold">{dict.parent.servicesTitle}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.parent.servicesIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  const k = dict.school.transport;
  const c = dict.school.canteen;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const sp = await searchParams;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.week)) ? str(sp.week) : "";
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => Promise.all([getParentServices(locale, key, week), getParentBusLive(locale, key)]));
  if ("denied" in res) return res.denied;
  const [d, live] = res.data;
  const base = `/${locale}/parent/services`;
  const weekday = new Intl.DateTimeFormat(`${localeMeta[locale].intl}-u-nu-latn`, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const menus = d.menus.filter((m) => m.starter || m.main || m.dessert || m.note);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={dict.school} done={sp.done} />
      <BusLive initial={live} locale={locale} t={dict.bus} directions={k.directions} />
      {d.children.length === 0 ? <Card><p className="text-sm text-ink-500">{t.noClass}</p></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {d.children.map((ch) => (
            <Card key={ch.id}>
              <h2 className="font-semibold"><bdi>{ch.name}</bdi> <span className="text-sm font-normal text-ink-500">· <bdi>{ch.class_name}</bdi></span></h2>
              <div className="mt-4 flex flex-col gap-4 text-sm">
                <section>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{t.bus}</h3>
                  {ch.transport === null ? <p className="text-ink-500">{t.noBus}</p>
                    : ch.transport.waiting ? <p className="text-warning-700">{t.busWaiting}</p> : (
                      <div className="grid gap-3">
                        {DIRECTIONS.map((w) => {
                          const tr = ch.transport?.[w];
                          return (
                            <div key={w} className="rounded-xl p-3 ring-1 ring-sand-200">
                              <p className="mb-1 font-semibold">{k.directions[w]}</p>
                              {!tr ? <p className="text-ink-500">{t.noTrip}</p> : (
                                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                                  <dt className="text-ink-500">{k.route}</dt><dd><bdi>{tr.route}</bdi></dd>
                                  <dt className="text-ink-500">{k.stop}</dt><dd>{tr.stop ? <bdi>{tr.stop}</bdi> : "—"}</dd>
                                  {tr.time && <><dt className="text-ink-500">{w === "to_school" ? k.pickup : k.dropoff}</dt>
                                    <dd><span dir="ltr" className="font-semibold">{tr.time}</span></dd></>}
                                  {tr.bus && <><dt className="text-ink-500">{k.bus}</dt><dd><bdi>{tr.bus}</bdi>{tr.plate && <> · <span dir="ltr">{tr.plate}</span></>}</dd></>}
                                  {tr.driver && <><dt className="text-ink-500">{k.driver}</dt><dd><bdi>{tr.driver}</bdi>
                                    {tr.driver_phone && <> · <a href={`tel:${tr.driver_phone}`} dir="ltr" className="font-semibold text-brand-700 hover:underline">{tr.driver_phone}</a></>}</dd></>}
                                  {tr.attendant && <><dt className="text-ink-500">{k.attendant}</dt><dd><bdi>{tr.attendant}</bdi></dd></>}
                                </dl>
                              )}
                            </div>
                          );
                        })}
                        {ch.transport.week && ch.transport.week.some((day) => day.to_school || day.home) && (
                          <div className="overflow-x-auto">
                            <p className="mb-1 font-semibold">{k.week}</p>
                            <table className="w-full text-start text-sm">
                              <thead><tr className="text-xs text-ink-500"><th className="py-1 text-start font-medium" />
                                {DIRECTIONS.map((w) => <th key={w} className="py-1 text-start font-medium">{k.short[w]}</th>)}</tr></thead>
                              <tbody className="divide-y divide-sand-200">
                                {ch.transport.week.map((day) => (
                                  <tr key={day.weekday}>
                                    <td className="py-1 pe-3 text-ink-500">{weekdayName(locale, day.weekday)}</td>
                                    {DIRECTIONS.map((w) => {
                                      const x = day[w];
                                      return <td key={w} className="py-1 pe-3">{!x ? "—" : <>
                                        <span dir="ltr" className="font-semibold">{x.time || x.start || "·"}</span>
                                        {x.special && <span className="ms-1 rounded bg-warning-100 px-1 text-xs text-warning-700">{k.special}</span>}</>}</td>;
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        <div className="rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
                          <p className="font-semibold">{k.notRidingTitle}</p>
                          <p className="mb-2 text-xs text-ink-500">{k.notRidingParentHelp.replace("{n}", String(d.skip_minutes ?? 30))}</p>
                          <ParentRideSkipForm t={dict.school} locale={locale} student={ch.id} today={d.today} />
                          {(ch.transport.skips ?? []).length > 0 && (
                            <ul className="mt-3 divide-y divide-sand-200">
                              {(ch.transport.skips ?? []).map((x) => (
                                <li key={x.id} className="flex flex-wrap items-center gap-x-3 py-1.5">
                                  <span className="font-medium"><bdi>{formatDate(x.date, locale)}</bdi></span>
                                  <span className="text-ink-500">{k.short[x.direction]} · {k.skipBy[x.source]}</span>
                                  <span className="ms-auto"><ParentRideBack t={dict.school} locale={locale} student={ch.id} date={x.date} direction={x.direction} /></span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        {(d.routes ?? []).length > 0 && (
                          <div className="rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
                            <p className="font-semibold">{k.changeTitle}</p>
                            <p className="mb-2 text-xs text-ink-500">{k.changeParentHelp.replace("{n}", String(d.skip_minutes ?? 30))}</p>
                            <ParentRideChangeForm t={dict.school} locale={locale} student={ch.id} today={d.today} routes={d.routes ?? []} />
                            {(ch.transport.changes ?? []).length > 0 && (
                              <ul className="mt-3 divide-y divide-sand-200">
                                {(ch.transport.changes ?? []).map((x) => (
                                  <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                                    <span className="font-medium"><bdi>{formatDate(x.date, locale)}</bdi></span>
                                    <span className="text-ink-500">{k.short[x.direction]} · <bdi>{x.route}</bdi> · <bdi>{x.stop}</bdi>{x.time && <> · <span dir="ltr">{x.time}</span></>}</span>
                                    <span className={`rounded px-1.5 text-xs ${x.state === "approved" ? "bg-success-100 text-success-700" : x.state === "refused" ? "bg-danger-100 text-danger-700" : "bg-warning-100 text-warning-700"}`}>{k.changeStates[x.state]}</span>
                                    {x.state === "refused" && x.reason && <span className="w-full text-xs text-danger-700"><bdi>{x.reason}</bdi></span>}
                                    {x.state !== "refused" && <span className="ms-auto"><ParentRideChangeCancel t={dict.school} locale={locale} student={ch.id} change={x.id} /></span>}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                        {(ch.transport.doors ?? []).map((door) => (
                          <ParentDoorForm key={door.stop_id} t={dict.school} locale={locale} student={ch.id} door={door} />
                        ))}
                      </div>
                    )}
                </section>
                <section>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{t.canteen}</h3>
                  {ch.canteen === null ? <p className="text-ink-500">{t.noCanteen}</p> : (
                    <p>{c.plans[ch.canteen.plan]} · {t.mealsThisMonth.replace("{n}", String(ch.canteen.meals))}
                      {ch.canteen.plan === "meal" && d.meal_price > 0 && <span className="text-ink-500"> ({c.perMeal.replace("{price}", formatMoney(d.meal_price, d.currency, locale))})</span>}</p>
                  )}
                  {ch.allergies && <p className="mt-2 rounded-lg bg-danger-100 px-2 py-1 text-xs text-danger-700">⚠ {c.allergies}: <bdi>{ch.allergies}</bdi></p>}
                </section>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{c.weekMenus} · <bdi>{formatDate(d.week_start, locale)}</bdi> – <bdi>{formatDate(d.week_end, locale)}</bdi></h2>
          <span className="flex gap-3 text-sm">
            <Link href={`${base}?week=${shift(d.week_start, -7)}`} className="text-brand-700 hover:underline">{c.previousWeek}</Link>
            <Link href={`${base}?week=${shift(d.week_start, 7)}`} className="text-brand-700 hover:underline">{c.nextWeek}</Link>
          </span>
        </div>
        {menus.length === 0 ? <p className="text-sm text-ink-500">{t.noMenu}</p> : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {menus.map((m) => (
              <li key={m.date} className={`rounded-xl p-3 ring-1 ${m.date === d.today ? "bg-brand-50 ring-brand-500" : "ring-sand-200"}`}>
                <p className="mb-1 text-sm font-semibold"><bdi>{weekday.format(new Date(`${m.date}T00:00:00Z`))}</bdi></p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                  {(["starter", "main", "dessert"] as const).filter((f) => m[f]).map((f) => (
                    <div key={f} className="contents"><dt className="text-ink-500">{c[f]}</dt><dd><bdi>{m[f]}</bdi></dd></div>
                  ))}
                </dl>
                {m.note && <p className="mt-1 text-xs text-ink-500"><bdi>{m.note}</bdi></p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
