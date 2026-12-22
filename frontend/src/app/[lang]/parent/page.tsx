import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getParentHome } from "@/lib/parent";
import { AnnouncementList } from "../school/messages/parts";
import { load, parentSession, termTone } from "./common";

export default async function ParentHomePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="home" path="">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Home dict={dict} locale={locale} />
      </Suspense>
    </ParentShell>
  );
}

async function Home({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.parent;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => getParentHome(locale, key));
  if ("denied" in res) return res.denied;
  const h = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, h.currency, locale)}</bdi>;
  return (
    <>
      <h1 className="text-2xl font-bold">{t.hello.replace("{name}", h.name)}</h1>
      <p className="mb-6 mt-1 text-sm text-ink-500">{t.intro}</p>
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-8">
          <div>
            <p className="text-xs text-ink-500">{t.balance}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${h.balance > 0 ? "" : "text-success-700"}`}>{money(h.balance)}</p>
          </div>
          {h.overdue > 0 && (
            <div>
              <p className="text-xs text-ink-500">{t.overdue}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-danger-700">{money(h.overdue)}</p>
            </div>
          )}
          {h.next_due && h.overdue <= 0 && h.balance > 0 && (
            <div>
              <p className="text-xs text-ink-500">{t.nextDue}</p>
              <p className="mt-1 text-lg font-semibold"><bdi>{formatDate(h.next_due, locale)}</bdi></p>
            </div>
          )}
        </div>
        <Link href={`/${locale}/parent/account`} className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${h.balance > 0 && h.card ? "bg-brand-600 text-white hover:bg-brand-700" : "bg-white ring-1 ring-sand-200 hover:bg-sand-100"}`}>
          {h.balance > 0 && h.card ? t.payNow : t.seeAccount}
        </Link>
      </Card>
      {((h.homework_due ?? 0) > 0 || (h.unread ?? 0) > 0 || h.children.some((c) => c.health_todo) || (h.contracts_todo ?? []).length > 0) && (
        <div className="mb-6 flex flex-wrap gap-3">
          {(h.contracts_todo ?? []).map((c) => (
            <Link key={`contract-${c.id}`} href={`/${locale}/parent/contract/${c.id}`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
              ✍ {t.papers.toSign.replace("{name}", c.child).replace("{year}", c.year)}
            </Link>
          ))}
          {h.children.filter((c) => c.health_todo).map((c) => (
            <Link key={`health-${c.id}`} href={`/${locale}/parent/child/${c.id}/health`} className="rounded-xl bg-warning-100 px-4 py-2.5 text-sm font-semibold text-warning-700 hover:bg-warning-100/70">
              ⚕ {t.health.todo.replace("{name}", c.name)}
            </Link>
          ))}
          {(h.homework_due ?? 0) > 0 && (
            <Link href={`/${locale}/parent/homework`} className="rounded-xl bg-accent-500/10 px-4 py-2.5 text-sm font-semibold hover:bg-accent-500/20">
              {t.homeworkDue.replace("{n}", String(h.homework_due))}
            </Link>
          )}
          {(h.unread ?? 0) > 0 && (
            <Link href={`/${locale}/parent/messages`} className="rounded-xl bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-100">
              {t.unreadMessages.replace("{n}", String(h.unread))}
            </Link>
          )}
        </div>
      )}
      {h.news && h.news.length > 0 && (
        <Card className="mb-6">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">{t.news}</h2>
            <Link href={`/${locale}/parent/messages`} className="text-xs font-semibold text-brand-700 hover:underline">{t.allNews}</Link>
          </div>
          <AnnouncementList dict={dict} locale={locale} items={h.news} parent />
        </Card>
      )}
      <h2 className="mb-3 text-lg font-semibold">{t.children}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {h.children.map((c) => (
          <Link key={c.id} href={`/${locale}/parent/child/${c.id}`} className="rounded-card bg-white p-5 shadow-sm ring-1 ring-sand-200 hover:ring-brand-500">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-lg font-semibold">{c.name}</p>
                <p className="text-sm text-ink-500">{c.class_name ? <><bdi>{c.class_name}</bdi> · {c.level_name}</> : t.noClass}</p>
              </div>
              {c.state === "left" && <Badge tone="neutral">{dict.school.students.state.left}</Badge>}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div><p className="text-xl font-bold tabular-nums">{c.absent}</p><p className="text-xs text-ink-500">{dict.school.detail.absent}</p></div>
              <div><p className={`text-xl font-bold tabular-nums ${c.unjustified > 0 ? "text-danger-700" : ""}`}>{c.unjustified}</p><p className="text-xs text-ink-500">{dict.school.detail.unjustified}</p></div>
              <div><p className="text-xl font-bold tabular-nums">{c.late}</p><p className="text-xs text-ink-500">{dict.school.detail.late}</p></div>
            </div>
            <ul className="mt-4 divide-y divide-sand-100 border-t border-sand-100 text-sm">
              {c.terms.map((r) => (
                <li key={r.term} className="flex items-center justify-between py-2">
                  <span>{dict.school.grades.terms[r.term]}</span>
                  {r.published ? (
                    <span className="flex items-center gap-2">
                      <span className={`font-semibold tabular-nums ${termTone(r.average, r.scale ?? 20)}`}><bdi>{r.average !== null ? `${r.average.toFixed(2)} / ${r.scale ?? 20}` : "—"}</bdi></span>
                      {r.mention && <Badge tone="success">{dict.school.grades.mentions[r.mention]}</Badge>}
                    </span>
                  ) : <span className="text-xs text-ink-500">{t.notPublished}</span>}
                </li>
              ))}
            </ul>
          </Link>
        ))}
      </div>
      {(h.school_phone || h.school_email) && (
        <p className="mt-8 text-center text-xs text-ink-500">
          {t.contact.replace("{school}", h.school)} {[h.school_phone, h.school_email].filter(Boolean).map((x) => <span key={x} dir="ltr" className="mx-1 inline-block">{x}</span>)}
        </p>
      )}
    </>
  );
}
