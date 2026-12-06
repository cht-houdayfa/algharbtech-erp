import Link from "next/link";
import { localeMeta, locales } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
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
          <h1 className="text-2xl font-bold">{dict.login.title}</h1>
          <p className="mt-1 mb-6 text-sm text-ink-500">{dict.login.subtitle}</p>
          <LoginForm t={dict.login} locale={locale} />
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
