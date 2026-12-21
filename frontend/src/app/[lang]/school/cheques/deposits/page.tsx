import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolDeposits } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../../common";
import { ChequesNav } from "../common";

export default async function DepositsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.cheques;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <h1 className="text-2xl font-bold">{k.depositsTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.depositsIntro}</p>
      <ChequesNav dict={dict} locale={locale} active="deposits" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.school;
  const k = t.cheques;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolDeposits(locale, key));
  if ("denied" in res) return res.denied;
  const d = res.data;
  return (
    <Card>
      {d.deposits.length === 0 ? <p className="text-sm text-ink-500">{k.noDeposits}</p> : (
        <ul className="divide-y divide-sand-100">
          {d.deposits.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span><Link href={`/${locale}/school/cheques/deposits/${x.id}`} className="font-semibold text-brand-700 hover:underline"><bdi>{x.name}</bdi></Link>
                <span className="block text-xs text-ink-500"><bdi>{formatDate(x.date, locale)}</bdi> · {x.bank} · {k.chequeCount.replace("{n}", String(x.count))}</span></span>
              <span className="font-semibold tabular-nums"><bdi>{formatMoney(x.total, d.currency, locale)}</bdi></span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
