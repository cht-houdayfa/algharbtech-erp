import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getCanteen } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { CanteenPupilForm, CanteenSettingsForm, MealsForm, MenusForm } from "./forms";

export default async function CanteenPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/canteen">
      <SchoolTabs dict={dict} locale={locale} active="canteen" />
      <h1 className="text-2xl font-bold">{t.canteen.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.canteen.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.canteen;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : "";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getCanteen(locale, key, asked));
  if ("denied" in res) return res.denied;
  const c = res.data;
  const base = `/${locale}/school/canteen`;
  const weekday = new Intl.DateTimeFormat(`${localeMeta[locale].intl}-u-nu-latn`, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const dayName = Object.fromEntries(c.menus.map((m) => [m.date, weekday.format(new Date(`${m.date}T00:00:00Z`))]));
  const todayMenu = c.menus.find((m) => m.date === c.date);
  const future = c.date > today;
  const monthly = c.pupils.filter((p) => p.canteen_plan !== "meal").length;
  const choices = [
    ...c.pupils.map((p) => ({ id: p.id, name: p.name, class_name: p.class_name, plan: (p.canteen_plan ?? "month") as "month" | "meal", allergies: p.allergies ?? "" })),
    ...c.candidates.map((p) => ({ ...p, plan: "none" as const, allergies: "" })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const money = (n: number) => <bdi>{formatMoney(n, c.currency, locale)}</bdi>;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-ink-500">{k.pupils}</p><p className="mt-1 text-2xl font-bold tabular-nums">{c.pupils.length}</p>
          <p className="mt-1 text-xs text-ink-500">{k.split.replace("{m}", String(monthly)).replace("{p}", String(c.pupils.length - monthly))}</p></Card>
        <Card><p className="text-xs text-ink-500">{k.prices}</p><p className="mt-1 text-lg font-bold">{money(c.fee)} <span className="text-sm font-normal text-ink-500">{t.transport.perMonth}</span></p>
          <p className="mt-1 text-xs text-ink-500">{k.perMeal.replace("{price}", formatMoney(c.meal_price, c.currency, locale))}</p></Card>
        <Card><p className="text-xs text-ink-500">{k.allergiesCount}</p>
          <p className={`mt-1 text-2xl font-bold tabular-nums ${c.allergies ? "text-danger-700" : ""}`}>{c.allergies}</p></Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card>
          <form action={base} className="mb-4 flex flex-wrap items-end gap-2">
            <Link href={`${base}?date=${shift(c.date, -1)}`} aria-label={k.previousDay} className="rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-sand-200 hover:bg-sand-100"><span className="inline-block rtl:rotate-180">‹</span></Link>
            <label className="text-sm">
              <span className="sr-only">{t.attendance.date}</span>
              <input name="date" type="date" dir="ltr" defaultValue={c.date} className={`${inputClass} w-44`} />
            </label>
            <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
            {c.date < today && <Link href={`${base}?date=${shift(c.date, 1)}`} aria-label={k.nextDay} className="rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-sand-200 hover:bg-sand-100"><span className="inline-block rtl:rotate-180">›</span></Link>}
          </form>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="font-semibold"><bdi>{formatDate(c.date, locale)}</bdi></h2>
            {c.taken ? <Badge tone="success">{k.taken}</Badge> : !future && <Badge tone="warning">{k.notTaken}</Badge>}
          </div>
          {todayMenu && (todayMenu.starter || todayMenu.main || todayMenu.dessert) && (
            <p className="mb-4 rounded-xl bg-sand-50 px-3 py-2 text-sm">
              <span className="font-medium">{k.menuOfDay}:</span>{" "}
              {[todayMenu.starter, todayMenu.main, todayMenu.dessert].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}<bdi>{x}</bdi></span>)}
            </p>
          )}
          {c.pupils.length === 0 ? <p className="text-sm text-ink-500">{k.noPupils}</p>
            : future ? <p className="text-sm text-ink-500">{k.futureDay}</p>
              : <MealsForm key={`${c.date}-${c.taken}`} t={t} locale={locale} date={c.date} pupils={c.pupils} taken={c.taken} />}
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-1 text-lg font-semibold">{k.pupilTitle}</h2>
            <p className="mb-4 text-sm text-ink-500">{k.pupilHelp}</p>
            <CanteenPupilForm t={t} locale={locale} date={c.date} pupils={choices} />
          </Card>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">{k.settings}</h2>
            <p className="mb-4 text-sm text-ink-500">{k.settingsHelp}</p>
            <CanteenSettingsForm t={t} locale={locale} fee={c.fee} mealPrice={c.meal_price} currency={c.currency} />
          </Card>
        </div>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{k.weekMenus} · <bdi>{formatDate(c.week_start, locale)}</bdi> – <bdi>{formatDate(c.week_end, locale)}</bdi></h2>
          <span className="flex gap-2 text-sm">
            <Link href={`${base}?date=${shift(c.week_start, -7)}`} className="text-brand-700 hover:underline">{k.previousWeek}</Link>
            <Link href={`${base}?date=${shift(c.week_start, 7)}`} className="text-brand-700 hover:underline">{k.nextWeek}</Link>
          </span>
        </div>
        <MenusForm key={c.week_start + JSON.stringify(c.menus)} t={t} locale={locale} date={c.date} menus={c.menus} dayName={dayName} />
      </Card>
    </div>
  );
}
