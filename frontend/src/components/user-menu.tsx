import Link from "next/link";
import { logout } from "@/app/auth-actions";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";

export async function UserMenu({ locale, dict }: { locale: Locale; dict: Dictionary }) {
  const session = await getSession();
  if (!session) return null;
  return (
    <form action={logout} className="flex items-center gap-3 text-sm">
      <input type="hidden" name="lang" value={locale} />
      <span className="hidden text-ink-500 sm:inline">
        {dict.app.signedInAs} <span className="font-semibold text-ink-900">{session.name}</span>
      </span>
      {!session.portal && <Link href={`/${locale}/me`} className="hidden whitespace-nowrap rounded-lg px-2 py-1.5 text-brand-700 hover:bg-brand-50 sm:inline">{dict.app.myRequests}</Link>}
      <button type="submit" className="whitespace-nowrap rounded-lg px-2 py-1.5 text-brand-700 sm:px-3 hover:bg-brand-50">{dict.app.logout}</button>
    </form>
  );
}

/** The signed-in company's name (the demo name only when no Odoo is connected). */
export async function CompanyName({ fallback }: { fallback: string }) {
  const session = await getSession();
  return session?.company || (process.env.ODOO_URL ? "" : fallback);
}
