import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getOverview } from "@/lib/school";
import { classFill } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "./common";

export default async function SchoolPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school">
      <SchoolTabs dict={dict} locale={locale} active="overview" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <Link href={`/${locale}/school/students/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.students.new}</Link>
      </div>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Overview dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Overview({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getOverview(locale, key));
  if ("denied" in res) return res.denied;
  const o = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, o.currency, locale)}</bdi>;
  if (!o.year) {
    return (
      <Card>
        <p className="text-sm text-ink-500">{t.overview.noYear}</p>
        <Link href={`/${locale}/school/classes`} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">{t.overview.setup}</Link>
      </Card>
    );
  }
  const month = new Intl.DateTimeFormat(locale === "ar" ? "ar-MA-u-nu-latn" : locale, { month: "long", year: "numeric" }).format(new Date(o.month));
  const base = `/${locale}/school`;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <p className="text-xs text-ink-500">{t.overview.pupils} · <bdi>{o.year.name}</bdi></p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{o.students}</p>
          <p className="mt-1 text-xs text-ink-500">{t.overview.split.replace("{girls}", String(o.girls)).replace("{boys}", String(o.boys))}</p>
        </Card>
        <Card>
          <p className="text-xs text-ink-500">{t.overview.families}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{o.families}</p>
          <p className="mt-1 text-xs text-ink-500">{t.overview.options.replace("{transport}", String(o.transport)).replace("{canteen}", String(o.canteen))}</p>
        </Card>
        <Card>
          <p className="text-xs text-ink-500">{t.overview.billed} · {month}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{money(o.month_billed)}</p>
          {o.families_to_bill > 0 ? (
            <Link href={`${base}/billing`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:underline">{t.overview.toBill.replace("{n}", String(o.families_to_bill))}</Link>
          ) : <p className="mt-1 text-xs text-ink-500">{t.overview.invoices.replace("{n}", String(o.month_invoices))}</p>}
        </Card>
        <Card>
          <p className="text-xs text-ink-500">{t.overview.receivable}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{money(o.receivable)}</p>
          {o.overdue > 0 && <p className="mt-1 text-xs text-danger-700">{t.overview.overdue} {money(o.overdue)}</p>}
        </Card>
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t.overview.today}</h2>
          <p className="mt-1 text-sm text-ink-500">
            {t.overview.rolls.replace("{n}", String(o.rolls_taken)).replace("{total}", String(o.classes.length))}
            {" · "}{t.attendance.counts.replace("{absent}", String(o.absent_today)).replace("{late}", String(o.late_today))}
          </p>
        </div>
        <Link href={`${base}/attendance`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.overview.takeRoll}</Link>
      </Card>
      {o.unassigned > 0 && (
        <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          {t.overview.unassigned.replace("{n}", String(o.unassigned))} <Link href={`${base}/students`} className="font-semibold underline">{t.overview.see}</Link>
        </p>
      )}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">{t.overview.classes}</h2>
          <Link href={`${base}/classes`} className="text-sm font-semibold text-brand-700 hover:underline">{t.overview.manage}</Link>
        </div>
        {o.classes.length === 0 ? <p className="text-sm text-ink-500">{t.classes.none}</p> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {o.classes.map((c) => {
              const fill = classFill(c.students, c.capacity);
              return (
                <Link key={c.id} href={`${base}/students?class=${c.id}`} className="rounded-xl p-4 ring-1 ring-sand-200 hover:ring-brand-500">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold"><bdi>{c.name}</bdi></p>
                    {fill.full && <Badge tone="warning">{t.classes.full}</Badge>}
                  </div>
                  <p className="text-xs text-ink-500">{c.level_name}{c.teacher && <> · {c.teacher}</>}</p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-sand-100">
                    <div className={`h-full rounded-full ${fill.full ? "bg-accent-500" : "bg-brand-500"}`} style={{ width: `${Math.round((fill.share ?? 0) * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-ink-500">{t.classes.seats.replace("{n}", String(c.students)).replace("{capacity}", String(c.capacity))}</p>
                </Link>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
