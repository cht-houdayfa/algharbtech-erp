import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getAnnouncements } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../school/common";
import { AnnouncementForm, DeleteAnnouncement } from "../../school/messages/forms";
import { AnnouncementList } from "../../school/messages/parts";

export default async function TeacherAnnouncementsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="announcements" path="/announcements">
      <h1 className="text-2xl font-bold">{dict.school.messages.announcements}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.teacher.announcementsIntro}</p>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.noAccess, () => getAnnouncements(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  const n = res.data;
  const base = `/${locale}/teacher/announcements`;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t.messages.newAnnouncement}</h2>
          {n.classes.length === 0 ? <p className="text-sm text-ink-500">{dict.teacher.noClasses}</p> : (
            <AnnouncementForm t={t} locale={locale} back={base} classes={n.classes} levels={[]} wholeSchool={false} />
          )}
        </Card>
        <Card>
          <AnnouncementList dict={dict} locale={locale} items={n.announcements}
            action={(a) => (a.mine ? <DeleteAnnouncement t={t} locale={locale} notice={a.id} back={base} /> : null)} />
        </Card>
      </div>
    </div>
  );
}
