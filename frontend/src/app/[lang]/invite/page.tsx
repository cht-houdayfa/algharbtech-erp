import Link from "next/link";
import { Suspense } from "react";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/config";
import { invitePost, type InviteInfo } from "@/lib/settings";
import { InviteForm } from "./invite-form";

// Public page behind an invitation link: the invited person chooses a password.
export default async function InvitePage({ searchParams }: PageProps<"/[lang]/invite">) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="grid min-h-screen place-items-center bg-brand-900 p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3 text-white">
          <div className="grid size-11 place-items-center rounded-xl bg-accent-500 text-xl font-bold">غ</div>
          <p className="text-lg font-bold">{dict.app.name}</p>
        </div>
        <section className="rounded-card bg-white p-8 shadow-xl">
          <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-sand-100" />}>
            <InviteCard dict={dict} locale={locale} searchParams={searchParams} />
          </Suspense>
        </section>
      </div>
    </main>
  );
}

async function InviteCard({ dict, locale, searchParams }: {
  dict: Dictionary; locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = dict.invite;
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw.slice(0, 1000) : "";
  const info = token ? await invitePost<InviteInfo>("/algharb/invite/info", { token }) : null;
  if (!info || !info.ok) {
    return (
      <>
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p className="mt-3 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{t.errors.invalid}</p>
        <Link href={`/${locale}/login`} className="mt-6 inline-block text-sm font-semibold text-brand-700 hover:underline">{t.toLogin}</Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-2xl font-bold">{t.hello.replace("{name}", info.name)}</h1>
      <p className="mt-1 text-sm text-ink-500">{t.subtitle.replace("{company}", info.company)}</p>
      <p className="mb-6 mt-3 text-sm">{t.login} <bdi dir="ltr" className="font-semibold">{info.login}</bdi></p>
      <InviteForm t={t} locale={locale} token={token} login={info.login} />
    </>
  );
}
