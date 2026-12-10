import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { ticket as getTicket } from "@/lib/pos";
import { requireSession } from "@/lib/session";
import { RefundForm } from "./refund-form";

type Params = Promise<{ id: string }>;

export default async function RefundPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="pos" path="/pos">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.pos;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let r;
  try {
    r = await getTicket(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  return (
    <>
      <Link href={`/${locale}/pos/ticket/${r.id}`} className="text-sm text-brand-700 hover:underline">{t.backToTicket}</Link>
      <h1 className="mb-1 text-2xl font-bold">{t.refundTitle} <bdi>{r.name}</bdi></h1>
      <p className="mb-6 max-w-3xl text-sm text-ink-500">{t.refundIntro}</p>
      {r.can_refund ? <RefundForm t={t} locale={locale} ticket={r} /> : <Card><p className="text-sm text-ink-500">{t.cannotRefund}</p></Card>}
    </>
  );
}
