import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getConversation } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { MessageForm } from "../forms";
import { MessageThread } from "../parts";

type Params = Promise<{ id: string }>;

export default async function ConversationPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/messages">
      <SchoolTabs dict={dict} locale={locale} active="messages" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.messages;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getConversation(locale, key, id));
  if ("denied" in res) return res.denied;
  const c = res.data;
  return (
    <div className="flex flex-col gap-5">
      <Link href={`/${locale}/school/messages`} className="w-fit text-sm text-brand-700 hover:underline">{k.backToInbox}</Link>
      <div>
        <h1 className="text-2xl font-bold">{c.family.name}</h1>
        <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-500">
          {[c.family.phone, c.family.email].filter(Boolean).map((x) => <span key={x} dir="ltr">{x}</span>)}
          <Link href={`/${locale}/school/families/${c.family.id}`} className="text-brand-700 hover:underline">{k.familyFile}</Link>
        </p>
        {c.children.length > 0 && (
          <p className="mt-1 text-sm">{c.children.map((s, i) => <span key={s.id}>{i > 0 && " · "}{s.name}{s.class_name && <> (<bdi>{s.class_name}</bdi>)</>}</span>)}</p>
        )}
      </div>
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2 bg-sand-50">
          <MessageThread dict={dict} locale={locale} messages={c.messages} me="school" school={k.office} />
        </Card>
        <Card className="h-fit">
          <MessageForm t={t} locale={locale} family={c.family.id} pupils={c.children} />
        </Card>
      </div>
    </div>
  );
}
