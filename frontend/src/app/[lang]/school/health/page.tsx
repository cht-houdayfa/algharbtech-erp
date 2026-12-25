import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getHealthOverview } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../common";
import { HealthAlerts } from "./form";

export default async function HealthPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.health;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/health">
      <SchoolTabs dict={dict} locale={locale} active="health" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.health;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const classId = Number(str(sp.class)) || undefined;
  const only = str(sp.only);
  const res = await guarded(locale, t.noAccess, () => getHealthOverview(locale, key, classId));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/health`;
  const pupils = d.pupils.filter((p) => only === "alerts" ? p.alerts.length > 0 : only === "todo" ? !p.confirmed : true);
  const q = (extra: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams();
    for (const [a, b] of Object.entries({ class: classId, only: only || undefined, ...extra })) if (b) s.set(a, String(b));
    const out = s.toString();
    return out ? `${base}?${out}` : base;
  };
  const stats: [string, number][] = [[k.records, d.counts.records], [k.confirmed, d.counts.confirmed], [k.withAlerts, d.counts.alerts], [k.severeCount, d.counts.severe], [k.shared, d.counts.shared]];
  const pill = (active: boolean) => `rounded-lg px-3 py-1.5 ${active ? "bg-white font-semibold shadow-sm ring-1 ring-sand-200" : "text-ink-500 hover:text-ink-900"}`;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stats.map(([label, n]) => (
          <Card key={label}><p className="text-2xl font-bold tabular-nums">{n}<span className="text-sm font-normal text-ink-500"> / {d.counts.pupils}</span></p><p className="text-xs text-ink-500">{label}</p></Card>
        ))}
      </div>
      <nav className="flex flex-wrap gap-1 text-sm" aria-label={k.filter}>
        <Link href={q({ class: undefined })} className={pill(!classId)}>{k.allClasses}</Link>
        {d.classes.map((c) => <Link key={c.id} href={q({ class: c.id })} className={pill(classId === c.id)}><bdi>{c.name}</bdi></Link>)}
      </nav>
      <nav className="flex flex-wrap gap-1 text-sm" aria-label={k.show}>
        <Link href={q({ only: undefined })} className={pill(!only)}>{k.everyone}</Link>
        <Link href={q({ only: "alerts" })} className={pill(only === "alerts")}>{k.onlyAlerts}</Link>
        <Link href={q({ only: "todo" })} className={pill(only === "todo")}>{k.onlyTodo}</Link>
      </nav>
      <Card>
        {pupils.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
          <ul className="divide-y divide-sand-100">
            {pupils.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex min-w-0 flex-col gap-1">
                  <Link href={`${base}/${p.id}`} className="font-medium hover:underline"><bdi>{p.name}</bdi></Link>
                  <span className="text-xs text-ink-500"><bdi>{p.class_name}</bdi>{p.contact && <> · <span dir="ltr">{p.contact}</span></>}</span>
                  <HealthAlerts alerts={p.alerts} severe={p.severe} />
                  {p.special_needs && <span className="rounded-lg bg-warning-100 px-2 py-0.5 text-xs font-semibold text-warning-700">{k.specialNeedsShort}</span>}
                </div>
                <div className="flex flex-wrap gap-1 text-xs">
                  {!p.exists ? <span className="rounded-lg bg-sand-100 px-2 py-0.5 text-ink-500">{k.empty}</span>
                    : p.confirmed ? <span className="rounded-lg bg-success-100 px-2 py-0.5 text-success-700">{k.isConfirmed}</span>
                      : <span className="rounded-lg bg-warning-100 px-2 py-0.5 text-warning-700">{k.notConfirmed}</span>}
                  {p.alerts.length > 0 && !p.share_alerts && <span className="rounded-lg bg-sand-100 px-2 py-0.5 text-ink-500">{k.notShared}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs text-ink-500">{k.privacy}</p>
    </div>
  );
}
