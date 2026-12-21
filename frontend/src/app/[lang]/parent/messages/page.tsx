import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getParentMessages } from "@/lib/parent";
import { str, type Search } from "../../school/common";
import { AnnouncementList, MessageThread } from "../../school/messages/parts";
import { load, parentSession } from "../common";
import { ParentMessageForm } from "./form";

export default async function ParentMessagesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="messages" path="/messages">
      <h1 className="mb-5 text-2xl font-bold">{dict.parent.messagesTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const sp = await searchParams;
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => getParentMessages(locale, key));
  if ("denied" in res) return res.denied;
  const m = res.data;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="h-fit">
        <h2 className="mb-1 font-semibold">{dict.school.messages.announcements}</h2>
        <AnnouncementList dict={dict} locale={locale} items={m.announcements} parent />
      </Card>
      <div className="flex flex-col gap-4">
        <Card className="bg-sand-50">
          <h2 className="mb-3 font-semibold">{t.conversation.replace("{school}", m.school)}</h2>
          <MessageThread dict={dict} locale={locale} messages={m.messages} me="family" school={m.school} />
        </Card>
        {str(sp.done) === "sent" && <p role="status" className="rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">{t.messageSent}</p>}
        <Card>
          <ParentMessageForm dict={dict} locale={locale} pupils={m.children} />
        </Card>
      </div>
    </div>
  );
}
