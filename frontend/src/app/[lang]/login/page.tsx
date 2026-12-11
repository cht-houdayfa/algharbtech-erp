import Link from "next/link";
import { InstallButton, SignedOutCleanup } from "@/components/pwa";
import { Suspense } from "react";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { signupConfigured, subscriptionStatus } from "@/lib/saas";
import { currentDb, onRootDomain } from "@/lib/tenant";
import { CompanyForm } from "./company-form";
import { LoginForm } from "./login-form";
import { PayLink } from "./pay-link";

export default async function LoginPage({ searchParams }: PageProps<"/[lang]/login">) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="grid min-h-screen place-items-center bg-brand-900 p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3 text-white">
          <div className="grid size-11 place-items-center rounded-xl bg-accent-500 text-xl font-bold">غ</div>
          <div>
            <p className="text-lg font-bold">{dict.app.name}</p>
            <p className="text-sm text-brand-100/80">{dict.app.tagline}</p>
          </div>
        </div>
        <section className="rounded-card bg-white p-8 shadow-xl">
          <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-sand-100" />}>
            <LoginCard dict={dict} locale={locale} searchParams={searchParams} />
          </Suspense>
        </section>
        <nav aria-label={dict.app.language} className="mt-6 flex justify-center gap-4 text-sm">
          {locales.map((l) => (
            <Link key={l} href={`/${l}/login`} lang={l} hrefLang={l}
              className={l === locale ? "font-semibold text-white" : "text-brand-100/70 hover:text-white"}>
              {localeMeta[l].label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}

/** Depends on the request: which company (sub-domain), its subscription, the welcome flag. */
async function LoginCard({ dict, locale, searchParams }: {
  dict: Dictionary; locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const chooseCompany = await onRootDomain();
  const status = chooseCompany ? null : await subscriptionStatus(await currentDb());
  const s = dict.saas.status;
  const blocked = status?.state === "suspended" || status?.state === "cancelled";
  const notice = blocked
    ? { tone: "bg-danger-100 text-danger-700", text: s[status!.state as "suspended" | "cancelled"] }
    : query.welcome || query.invited
      ? { tone: "bg-success-100 text-success-700", text: query.invited ? dict.invite.ready : s.welcome }
      : status?.state === "trial" && status.trialEnd
        ? { tone: "bg-brand-50 text-brand-700", text: s.trial.replace("{date}", formatDate(status.trialEnd, locale)) }
        : null;
  return (
    <>
      {query.out && <SignedOutCleanup />}
      {chooseCompany ? (
        <>
          <h1 className="text-2xl font-bold">{dict.saas.company.title}</h1>
          <p className="mt-1 mb-6 text-sm text-ink-500">{dict.saas.company.subtitle}</p>
          <CompanyForm t={dict.saas.company} locale={locale} root={process.env.ROOT_DOMAIN!} />
        </>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{dict.login.title}</h1>
          <p className="mt-1 mb-6 text-sm text-ink-500">{dict.login.subtitle}</p>
          {notice && <p role="status" className={`mb-5 rounded-xl px-3 py-2 text-sm ${notice.tone}`}>{notice.text}</p>}
          {status?.state === "suspended" && signupConfigured() && <PayLink t={dict.saas.payLink} />}
          <LoginForm t={dict.login} locale={locale} defaultLogin={typeof query.login === "string" ? query.login.slice(0, 200) : undefined} />
          <div className="mt-4 flex justify-center"><InstallButton t={dict.pwa} className="text-brand-700 hover:bg-brand-50" /></div>
        </>
      )}
      {signupConfigured() && (
        <p className="mt-6 text-center text-sm text-ink-500">
          {dict.saas.company.noAccount}{" "}
          <Link href={`/${locale}/signup`} className="font-semibold text-brand-700 hover:underline">{dict.saas.nav.signup}</Link>
        </p>
      )}
    </>
  );
}
