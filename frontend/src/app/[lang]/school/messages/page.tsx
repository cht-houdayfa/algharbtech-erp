import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDateTime } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAnnouncements, getInbox } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { AnnouncementForm, DeleteAnnouncement } from "./forms";
import { AnnouncementList } from "./parts";

export default async function MessagesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/messages">
      <SchoolTabs dict={dict} locale={locale} active="messages" />
      <h1 className="text-2xl font-bold">{t.messages.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.messages.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.messages;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const q = str(sp.q).slice(0, 80);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getInbox(locale, key, q), getAnnouncements(locale, key)]));
  if ("denied" in res) return res.denied;
  const [inbox, notices] = res.data;
  const base = `/${locale}/school/messages`;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="h-fit">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{k.inbox}</h2>
            {inbox.unread > 0 && <Badge tone="danger">{k.unread.replace("{n}", String(inbox.unread))}</Badge>}
          </div>
          <form action={base} className="mb-3 flex gap-2">
            <input name="q" defaultValue={q} placeholder={k.searchFamily} className={inputClass} />
            <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
          </form>
          {inbox.threads.length === 0 ? <p className="text-sm text-ink-500">{k.noThreads}</p> : (
            <ul className="divide-y divide-sand-100">
              {inbox.threads.map((th) => (
                <li key={th.partner_id}>
                  <Link href={`${base}/${th.partner_id}`} className="flex items-start gap-3 py-3 hover:bg-sand-50">
                    <div className="min-w-0 flex-1">
                      <p className={`truncate ${th.unread ? "font-bold" : "font-semibold"}`}>{th.name}</p>
                      <p dir="auto" className="truncate text-start text-sm text-ink-500">
                        {th.last_author === "school" && <span className="text-ink-700">{k.you} </span>}{th.last}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-xs text-ink-500"><bdi>{formatDateTime(th.date, locale)}</bdi></span>
                      {th.unread > 0 && <Badge tone="danger">{th.unread}</Badge>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-ink-500">{k.writeHelp}</p>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">{k.newAnnouncement}</h2>
            <AnnouncementForm t={t} locale={locale} back={base} classes={notices.classes} levels={notices.levels} wholeSchool={notices.whole_school} />
          </Card>
          <Card>
            <h2 className="mb-1 font-semibold">{k.announcements}</h2>
            <AnnouncementList dict={dict} locale={locale} items={notices.announcements}
              action={(a) => (a.mine ? <DeleteAnnouncement t={t} locale={locale} notice={a.id} back={base} /> : null)} />
          </Card>
        </div>
      </div>
    </div>
  );
}
