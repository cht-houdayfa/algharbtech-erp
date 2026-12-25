import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { CopyLink } from "@/components/copy-link";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAdmissions } from "@/lib/admission";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { ADMISSION_FILTERS, ADMISSION_TONES, admissionFilter } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { AdmissionSettingsForm } from "./forms";

export default async function AdmissionsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/admissions">
      <SchoolTabs dict={dict} locale={locale} active="admissions" />
      <h1 className="text-2xl font-bold">{t.admissions.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.admissions.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.admissions;
  const states = dict.admission.states;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const filter = admissionFilter(sp.state);
  const q = str(sp.q).slice(0, 64);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getAdmissions(locale, key, { state: filter === "all" ? "" : filter, search: q }));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/admissions`;
  const formLink = `${await requestBaseUrl()}/${locale}/admission`;
  const counts = { ...d.counts, open: d.counts.new + d.counts.review + d.counts.waitlist,
    all: Object.values(d.counts).reduce((a, b) => a + b, 0) };
  const label = (f: (typeof ADMISSION_FILTERS)[number]) => (f === "open" ? k.toDecide : f === "all" ? k.all : states[f]);
  const isOpen = Boolean(d.settings.year_id);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-3 font-semibold">{k.seats}{d.year && <span className="font-normal text-ink-500"> · <bdi>{d.year.name}</bdi></span>}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{k.level}</th>
                  <th className="py-2 text-end font-medium">{k.capacity}</th>
                  <th className="py-2 text-end font-medium">{k.pupils}</th>
                  <th className="py-2 text-end font-medium">{k.left}</th>
                  <th className="py-2 text-end font-medium">{k.toDecide}</th>
                  <th className="py-2 text-end font-medium">{states.waitlist}</th>
                  <th className="py-2 text-end font-medium">{states.accepted}</th>
                </tr>
              </thead>
              <tbody>
                {d.seats.map((r) => (
                  <tr key={r.level_id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2">{r.level_name}{r.classes === 0 && <span className="ms-2 text-xs text-warning-700">{k.noClassShort}</span>}</td>
                    <td className="py-2 text-end tabular-nums">{r.classes === 0 ? "—" : r.capacity ?? k.noLimit}</td>
                    <td className="py-2 text-end tabular-nums">{r.pupils}</td>
                    <td className={`py-2 text-end font-semibold tabular-nums ${r.left === 0 && r.classes > 0 ? "text-danger-700" : ""}`}>
                      {r.classes === 0 ? "—" : r.left ?? "∞"}
                    </td>
                    <td className="py-2 text-end tabular-nums">{r.open || "—"}</td>
                    <td className={`py-2 text-end tabular-nums ${r.waitlist ? "text-warning-700" : ""}`}>{r.waitlist || "—"}</td>
                    <td className="py-2 text-end tabular-nums">{r.accepted || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-ink-500">{k.seatsHelp}</p>
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">{k.form}</h2>
            <Badge tone={isOpen ? "success" : "neutral"}>{isOpen ? k.openBadge.replace("{year}", d.settings.year_name) : k.closedBadge}</Badge>
          </div>
          {isOpen && (
            <div className="mb-4">
              <p className="mb-2 text-xs text-ink-500">{k.share}</p>
              <CopyLink url={formLink} label={dict.admission.copy} copied={dict.admission.copied} />
            </div>
          )}
          {d.settings.can_edit
            ? <AdmissionSettingsForm t={t} locale={locale} years={d.settings.years} yearId={d.settings.year_id} note={d.settings.note}
                cndp={d.settings.cndp_number} hosting={d.settings.hosting} countries={d.settings.countries} />
            : <p className="text-sm text-ink-500">{k.directorOnly}</p>}
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <nav className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sand-100 p-1 text-sm">
            {ADMISSION_FILTERS.map((f) => (
              <Link key={f} href={`${base}?${new URLSearchParams({ state: f, ...(q ? { q } : {}) })}`} aria-current={f === filter ? "page" : undefined}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 ${f === filter ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                {label(f)} <span className="text-xs tabular-nums text-ink-500">{counts[f]}</span>
              </Link>
            ))}
          </nav>
          <form action={base} className="flex gap-2">
            <input type="hidden" name="state" value={filter} />
            <input name="q" defaultValue={q} placeholder={k.search} aria-label={k.search} className={`${inputClass} w-64`} />
            <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
          </form>
        </div>
        {d.applications.length === 0 ? <p className="py-8 text-center text-sm text-ink-500">{k.none}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{k.reference}</th>
                  <th className="py-2 text-start font-medium">{k.child}</th>
                  <th className="py-2 text-start font-medium">{k.level}</th>
                  <th className="py-2 text-start font-medium">{k.family}</th>
                  <th className="py-2 text-start font-medium">{k.received}</th>
                  <th className="py-2 text-end font-medium">{k.status}</th>
                </tr>
              </thead>
              <tbody>
                {d.applications.map((a) => (
                  <tr key={a.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2.5 text-xs text-ink-500"><bdi dir="ltr">{a.name}</bdi></td>
                    <td className="py-2.5">
                      <Link href={`${base}/${a.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{a.child_name}</bdi></Link>
                      {a.age !== null && <span className="ms-2 text-xs text-ink-500">{k.age.replace("{n}", String(a.age))}</span>}
                    </td>
                    <td className="py-2.5">{a.level_name}</td>
                    <td className="py-2.5">
                      <bdi>{a.guardian_name}</bdi>
                      <span className="block text-xs text-ink-500"><bdi dir="ltr">{a.guardian_phone}</bdi></span>
                      {a.family_id && ["new", "review", "waitlist"].includes(a.state) && <span className="text-xs text-brand-700">{k.knownFamily}</span>}
                    </td>
                    <td className="py-2.5 text-xs text-ink-500">{a.date ? formatDate(a.date, locale) : ""}{a.source === "office" && <> · {k.office}</>}</td>
                    <td className="py-2.5 text-end">
                      <Badge tone={ADMISSION_TONES[a.state]}>{states[a.state]}{a.state === "waitlist" && a.position ? ` · ${a.position}` : ""}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
