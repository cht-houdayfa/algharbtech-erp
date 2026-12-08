import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getPlans } from "@/lib/saas";
import { tenantMode } from "@/lib/tenant";
import { SignupForm } from "./signup-form";

export default async function SignupPage({ searchParams }: PageProps<"/[lang]/signup">) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.saas.signup;
  return (
    <PublicShell dict={dict} locale={locale} path="/signup">
      <section className="rounded-card bg-white p-8 shadow-xl">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p className="mt-1 mb-6 text-sm text-ink-500">{t.subtitle}</p>
        <Suspense fallback={<div className="h-[36rem] animate-pulse rounded-xl bg-sand-100" />}>
          <Form t={t} locale={locale} searchParams={searchParams} />
        </Suspense>
        <p className="mt-6 text-center text-sm text-ink-500">
          {t.haveAccount}{" "}
          <Link href={`/${locale}/login`} className="font-semibold text-brand-700 hover:underline">{dict.saas.nav.login}</Link>
        </p>
      </section>
    </PublicShell>
  );
}

async function Form({ t, locale, searchParams }: {
  t: Dictionary["saas"]["signup"]; locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [plans, query] = await Promise.all([getPlans(locale), searchParams]);
  const wanted = typeof query.plan === "string" ? query.plan : "";
  const plan = plans.find((p) => p.code === wanted)?.code ?? plans[1]?.code ?? plans[0]?.code ?? "";
  const root = tenantMode() ? process.env.ROOT_DOMAIN! : "algharb.ma";
  return <SignupForm t={t} locale={locale} plans={plans.map((p) => ({ code: p.code, name: p.name }))} plan={plan} root={root} />;
}
