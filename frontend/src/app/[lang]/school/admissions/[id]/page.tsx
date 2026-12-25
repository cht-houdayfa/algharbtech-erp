import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAdmission } from "@/lib/admission";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { ADMISSION_TONES } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { AcceptForm, DecisionButtons } from "../forms";

export default async function AdmissionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/admissions">
      <SchoolTabs dict={dict} locale={locale} active="admissions" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <><dt className="text-ink-500">{label}</dt><dd className="min-w-0 break-words">{children || "—"}</dd></>;
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Promise<{ id: string }>; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.admissions;
  const a1 = dict.admission;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getAdmission(locale, key, Number(id)));
  if ("denied" in res) return res.denied;
  const { application: a, classes, family, registration, insurance, currency } = res.data;
  const money = (n: number) => formatMoney(n, currency, locale);
  const open = ["new", "review", "waitlist"].includes(a.state);
  const langs = { ar: "العربية", fr: "Français", en: "English" } as const;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/${locale}/school/admissions`} className="text-sm text-brand-700 hover:underline">← {k.title}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{a.child_name}</h1>
          <Badge tone={ADMISSION_TONES[a.state]}>{a1.states[a.state]}{a.state === "waitlist" && a.position ? ` · ${k.position.replace("{n}", String(a.position))}` : ""}</Badge>
        </div>
        <p className="mt-1 text-sm text-ink-500">
          <bdi dir="ltr">{a.name}</bdi> · {a.level_name} · <bdi>{a.year_name}</bdi>{a.date && <> · {k.receivedOn.replace("{date}", formatDate(a.date, locale))}</>} · {a.source === "web" ? k.web : k.office}
        </p>
      </div>
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <h2 className="mb-3 font-semibold">{a1.sectionChild}</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <Row label={a1.childName}>{a.child_name}</Row>
              <Row label={a1.childNameLatin}><bdi dir="ltr">{a.child_name_latin}</bdi></Row>
              <Row label={a1.birthDate}>{a.birth_date && <>{formatDate(a.birth_date, locale)}{a.age !== null && <span className="text-ink-500"> · {k.ageAtStart.replace("{n}", String(a.age))}</span>}</>}</Row>
              <Row label={a1.gender}>{a.gender === "female" ? a1.girl : a.gender === "male" ? a1.boy : ""}</Row>
              <Row label={a1.previousSchool}>{a.previous_school}</Row>
              <Row label={a1.massar}><bdi dir="ltr">{a.massar_code}</bdi></Row>
              <Row label={k.options}>{[a.transport && a1.transport, a.canteen && a1.canteen].filter(Boolean).join(" · ")}</Row>
              <Row label={a1.needs}><span dir="auto" className="block whitespace-pre-line">{a.needs}</span></Row>
            </dl>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{a1.sectionFamily}</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <Row label={a1.guardianName}>{a.guardian_name}</Row>
              <Row label={a1.phone}><a href={`tel:${a.guardian_phone.replace(/\s/g, "")}`} dir="ltr" className="text-brand-700 hover:underline"><bdi>{a.guardian_phone}</bdi></a></Row>
              <Row label={a1.email}>{a.guardian_email && <a href={`mailto:${a.guardian_email}`} dir="ltr" className="text-brand-700 hover:underline"><bdi>{a.guardian_email}</bdi></a>}</Row>
              <Row label={a1.city}>{a.city}</Row>
              <Row label={a1.language}>{langs[a.guardian_lang]}</Row>
              <Row label={k.agreed}>{a.consent_on ? formatDate(a.consent_on, locale) : a.source === "office" ? k.agreedNone : ""}</Row>
              <Row label={a1.message}><span dir="auto" className="block whitespace-pre-line">{a.message}</span></Row>
            </dl>
            {family && open && (
              <div className="mt-4 rounded-xl bg-brand-50 p-3 text-sm text-brand-700">
                <p className="font-semibold">{k.familyFound.replace("{name}", family.name)}</p>
                {family.children.length > 0 && <p className="mt-1">{k.siblings} {family.children.map((c) => `${c.name}${c.class_name ? ` (${c.class_name})` : ""}`).join(", ")}</p>}
                <Link href={`/${locale}/school/families/${family.id}`} className="mt-1 inline-block font-semibold hover:underline">{k.openFamily}</Link>
              </div>
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          {open ? (
            <Card>
              <h2 className="mb-1 font-semibold">{k.acceptTitle}</h2>
              <p className="mb-4 text-xs text-ink-500">{k.acceptHelp}</p>
              <AcceptForm t={t} locale={locale} application={a.id} today={today}
                classes={classes.map((c) => ({ id: c.id, name: c.name, free: c.free }))}
                family={family ? { id: family.id, name: family.name } : null}
                fees={registration + insurance ? money(registration + insurance) : null} insured={insurance > 0} />
            </Card>
          ) : (
            <Card>
              <h2 className="mb-3 font-semibold">{k.decision}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <Row label={k.decidedOn}>{a.decided_on && formatDate(a.decided_on, locale)}</Row>
                {a.state === "accepted" && (
                  <>
                    <Row label={k.pupil}>{a.student_id && <Link href={`/${locale}/school/students/${a.student_id}`} className="text-brand-700 hover:underline">{a.student_name}</Link>}</Row>
                    <Row label={t.form.class}>{a.class_name}</Row>
                    <Row label={k.invoice}>{a.invoice_id ? <>{a.family_id
                      ? <Link href={`/${locale}/school/families/${a.family_id}`} dir="ltr" className="text-brand-700 hover:underline"><bdi>{a.invoice_name}</bdi></Link>
                      : <bdi dir="ltr">{a.invoice_name}</bdi>} · <bdi>{money(a.invoice_total)}</bdi></> : k.notBilled}</Row>
                  </>
                )}
                {a.state === "refused" && <Row label={k.reason}><span className="whitespace-pre-line">{a.refusal_reason}</span></Row>}
              </dl>
            </Card>
          )}
          <Card>
            <h2 className="mb-3 font-semibold">{open ? k.otherDecisions : k.actions}</h2>
            <DecisionButtons t={t} locale={locale} application={a.id} state={a.state} />
            {!open && a.state === "accepted" && <p className="text-sm text-ink-500">{k.acceptedHelp}</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
