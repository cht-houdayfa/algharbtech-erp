import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSetup } from "@/lib/school";
import { classFill } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ClassForm, CmiForm, LevelForm, NextLevelsForm, SettingsForm, YearForm } from "./forms";

export default async function ClassesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/classes">
      <SchoolTabs dict={dict} locale={locale} active="classes" />
      <h1 className="text-2xl font-bold">{t.setup.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.setup.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Setup dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Setup({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const yearParam = /^\d+$/.test(str(sp.year)) ? Number(sp.year) : undefined;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSetup(locale, key, yearParam));
  if ("denied" in res) return res.denied;
  const s = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, s.currency, locale)}</bdi>;
  const year = s.years.find((y) => y.id === s.year_id);
  const activeLevels = s.levels.filter((l) => l.active);
  const unset = s.next_levels ?? [];
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t.setup.classes}</h2>
          {s.years.length > 0 && (
            <nav className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
              {s.years.map((y) => (
                <Link key={y.id} href={`/${locale}/school/classes?year=${y.id}`} aria-current={y.id === s.year_id ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 ${y.id === s.year_id ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}><bdi>{y.name}</bdi></Link>
              ))}
            </nav>
          )}
        </div>
        {year && <p className="mb-4 text-xs text-ink-500"><bdi>{formatDate(year.date_start, locale)}</bdi> → <bdi>{formatDate(year.date_end, locale)}</bdi></p>}
        {!year ? <p className="text-sm text-ink-500">{t.overview.noYear}</p> : s.classes.length === 0 ? <p className="text-sm text-ink-500">{t.classes.none}</p> : (
          <div className="overflow-x-auto">
            <table className="mb-4 w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{t.setup.className}</th>
                  <th className="py-2 text-start font-medium">{t.setup.level}</th>
                  <th className="py-2 text-start font-medium">{t.setup.teacher}</th>
                  <th className="py-2 text-end font-medium">{t.setup.pupils}</th>
                  {s.manager && <th className="py-2" />}
                </tr>
              </thead>
              <tbody>
                {s.classes.map((c) => {
                  const fill = classFill(c.students, c.capacity);
                  return (
                    <tr key={c.id} className="border-b border-sand-100 align-top last:border-0">
                      <td className="py-2.5 font-semibold"><Link href={`/${locale}/school/students?class=${c.id}`} className="hover:underline"><bdi>{c.name}</bdi></Link></td>
                      <td className="py-2.5">{c.level_name}</td>
                      <td className="py-2.5">{c.teacher || "—"}</td>
                      <td className="py-2.5 text-end tabular-nums">{c.students} / {c.capacity} {fill.full && <Badge tone="warning">{t.classes.full}</Badge>}</td>
                      {s.manager && (
                        <td className="py-2.5 ps-4 text-end">
                          <details className="text-start">
                            <summary className="cursor-pointer text-end text-xs font-semibold text-brand-700">{t.setup.edit}</summary>
                            <div className="mt-3 w-[40rem] max-w-[80vw]"><ClassForm t={t} locale={locale} yearId={c.year_id} levels={activeLevels} cls={c} teachers={s.teachers} rooms={s.rooms} /></div>
                          </details>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {s.manager && year && activeLevels.length > 0 && (
          <div className="rounded-xl bg-sand-50 p-4"><ClassForm t={t} locale={locale} yearId={year.id} levels={activeLevels} teachers={s.teachers} rooms={s.rooms} /></div>
        )}
        {s.manager && <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-brand-700">{t.setup.newYear}</summary><div className="mt-3"><YearForm t={t} locale={locale} /></div></details>}
      </Card>

      <Card>
        <h2 id="levels" className="mb-4 scroll-mt-24 font-semibold">{t.setup.levels}</h2>
        {s.manager && unset.length > 0 && (
          <div className="mb-4 rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
            <p className="font-semibold">{t.setup.nextTitle.replace("{n}", String(unset.length))}</p>
            <p>{t.setup.nextWhy}</p>
            <NextLevelsForm t={t} locale={locale} proposals={unset} levels={activeLevels} open={sp.order === "1"} />
          </div>
        )}
        {s.levels.length === 0 ? <p className="mb-4 text-sm text-ink-500">{t.setup.noLevels}</p> : (
          <div className="overflow-x-auto">
            <table className="mb-4 w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{t.setup.levelName}</th>
                  <th className="py-2 text-start font-medium">{t.setup.cycle}</th>
                  <th className="py-2 text-end font-medium">{t.setup.tuition}</th>
                  <th className="py-2 text-end font-medium">{t.setup.registration}</th>
                  <th className="py-2 text-end font-medium">{t.setup.reregistration}</th>
                  <th className="py-2 text-end font-medium">{t.setup.insurance}</th>
                  <th className="px-3 py-2 text-start font-medium">{t.setup.nextLevel}</th>
                  {s.manager && <th className="py-2" />}
                </tr>
              </thead>
              <tbody>
                {s.levels.map((l) => (
                  <tr key={l.id} className={`border-b border-sand-100 align-top last:border-0 ${l.active ? "" : "text-ink-500"}`}>
                    <td className="py-2.5 font-semibold">{l.name} {!l.active && <Badge tone="neutral">{t.setup.archived}</Badge>}</td>
                    <td className="py-2.5">{t.cycles[l.cycle]}</td>
                    <td className="py-2.5 text-end tabular-nums">{money(l.tuition)}</td>
                    <td className="py-2.5 text-end tabular-nums">{l.registration ? money(l.registration) : "—"}</td>
                    <td className="py-2.5 text-end tabular-nums">{l.reregistration ? money(l.reregistration) : "—"}</td>
                    <td className="py-2.5 text-end tabular-nums">{l.insurance ? money(l.insurance) : "—"}</td>
                    <td className="px-3 py-2.5">{l.next_level_name || (l.last_level ? <span className="text-ink-500">{t.setup.lastLevel}</span> : l.active ? <Badge tone="warning">{t.setup.nextUnset}</Badge> : "—")}</td>
                    {s.manager && (
                      <td className="py-2.5 ps-4 text-end">
                        <details className="text-start">
                          <summary className="cursor-pointer text-end text-xs font-semibold text-brand-700">{t.setup.edit}</summary>
                          <div className="mt-3 w-[48rem] max-w-[80vw]"><LevelForm t={t} locale={locale} level={l} levels={activeLevels} /></div>
                        </details>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {s.manager && <div className="rounded-xl bg-sand-50 p-4"><LevelForm t={t} locale={locale} levels={activeLevels} /></div>}
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">{t.setup.fees}</h2>
        <p className="mb-4 text-sm text-ink-500">{t.setup.feesIntro}</p>
        {s.manager ? <SettingsForm t={t} locale={locale} settings={s.settings} /> : (
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-ink-500">{t.setup.transportFee}</dt><dd className="font-semibold">{money(s.settings.transport_fee)}</dd></div>
            <div><dt className="text-ink-500">{t.setup.canteenFee}</dt><dd className="font-semibold">{money(s.settings.canteen_fee)}</dd></div>
            <div><dt className="text-ink-500">{t.setup.sibling}</dt><dd className="font-semibold"><bdi>{s.settings.sibling_discount} %</bdi></dd></div>
          </dl>
        )}
      </Card>

      {s.manager && s.settings.cmi_client_id !== undefined && (
        <Card>
          <h2 className="mb-1 font-semibold">{t.cmi.title}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.cmi.intro}</p>
          <CmiForm t={t} locale={locale} clientId={s.settings.cmi_client_id} keySet={Boolean(s.settings.cmi_key_set)} live={Boolean(s.settings.cmi_live)} />
        </Card>
      )}
    </div>
  );
}
