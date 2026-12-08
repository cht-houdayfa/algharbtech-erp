import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { getPlans } from "@/lib/saas";

export default async function PricingPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.saas.pricing;
  return (
    <PublicShell dict={dict} locale={locale} path="/pricing" wide>
      <section className="text-center text-white">
        <h1 className="text-3xl font-bold">{t.title}</h1>
        <p className="mx-auto mt-3 max-w-2xl text-brand-100/80">{t.subtitle}</p>
      </section>
      <Suspense fallback={<div className="mt-10 h-96 animate-pulse rounded-card bg-white/10" />}>
        <Plans t={t} locale={locale} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-brand-100/80">{t.billing}</p>
    </PublicShell>
  );
}

async function Plans({ t, locale }: { t: Dictionary["saas"]["pricing"]; locale: Locale }) {
  const plans = await getPlans(locale);
  return plans.length ? (
        <ul className="mt-10 grid gap-5 md:grid-cols-3">
          {plans.map((plan, i) => (
            <li key={plan.code}
              className={`flex flex-col rounded-card bg-white p-6 shadow-xl ${i === 1 ? "ring-4 ring-accent-500" : ""}`}>
              <h2 className="text-lg font-bold">{plan.name}</h2>
              <p className="mt-3">
                <span className="text-3xl font-bold" dir="ltr">{formatMAD(plan.price, locale)}</span>{" "}
                <span className="text-sm text-ink-500">{t.perMonth}</span>
              </p>
              <p className="mt-1 text-sm font-medium text-brand-700">{t.users.replace("{n}", String(plan.maxUsers))}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-ink-700">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2"><span aria-hidden className="text-success-700">✓</span>{f}</li>
                ))}
              </ul>
              <Link href={`/${locale}/signup?plan=${encodeURIComponent(plan.code)}`}
                className="mt-6 rounded-xl bg-brand-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-700">
                {t.choose}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-10 rounded-card bg-white p-6 text-center text-ink-700">{t.empty}</p>
      );
}
