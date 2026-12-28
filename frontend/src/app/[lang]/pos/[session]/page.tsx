import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odoo, OdooError, odooConfigured } from "@/lib/odoo";
import { sessionDetail } from "@/lib/pos";
import { requireSession } from "@/lib/session";
import type { CatalogItem } from "../actions";
import { Till } from "./till";

type Params = Promise<{ session: string }>;

export default async function TillPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="pos" path="/pos">
      <Suspense fallback={<div className="h-[32rem] animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.pos;
  const id = Number((await params).session);
  if (!Number.isInteger(id) || id <= 0) notFound();
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let detail, catalog, categories;
  try {
    detail = await sessionDetail(locale, session.key, id);
    [catalog, categories] = detail.state === "open"
      ? await Promise.all([
        odoo<CatalogItem[]>(session.key, "pos.session", "algharb_pos_catalog", { ids: [id], query: "", limit: 24 }, locale),
        odoo<{ id: number; name: string }[]>(session.key, "pos.session", "algharb_pos_categories", { ids: [id] }, locale),
      ])
      : [[], []];
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  if (detail.state !== "open") redirect(`/${locale}/pos/sessions/${id}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/${locale}/pos`} className="text-sm text-brand-700 hover:underline">{t.allRegisters}</Link>
          <h1 className="text-2xl font-bold">{detail.register} <span className="text-base font-normal text-ink-500"><bdi>{detail.name}</bdi></span></h1>
        </div>
        <Link href={`/${locale}/pos/sessions/${id}`} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.closeLink}</Link>
      </div>
      <Till t={t} scanText={dict.scan} locale={locale} session={id} methods={detail.register_methods} initial={catalog} categories={categories} currency={detail.currency} />
    </>
  );
}
