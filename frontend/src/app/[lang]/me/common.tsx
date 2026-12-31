import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { logout } from "@/app/auth-actions";
import { InstallButton } from "@/components/pwa";
import { PushButton } from "@/components/push-button";
import { Badge, Card, type Tone } from "@/components/ui";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import type { Clocked, RequestRow, RequestState } from "@/lib/selfservice";
import { clockTime } from "@/lib/selfservice-codes";
import { requireSession, type Session } from "@/lib/session";

const tones: Record<RequestState, Tone> = { pending: "warning", returned: "brand", approved: "success", rejected: "danger", cancelled: "neutral" };

export function StateBadge({ t, state }: { t: Dictionary["me"]; state: RequestState }) {
  return <Badge tone={tones[state]}>{t.states[state]}</Badge>;
}

/** Points from the first date or step to the next, in the reading direction. */
export const arrow = (locale: Locale) => (localeMeta[locale].dir === "rtl" ? "←" : "→");

/** "Annual leave · 3 → 5 January 2027 · 3 days" */
export function Summary({ t, locale, row }: { t: Dictionary["me"]; locale: Locale; row: RequestRow }) {
  return (
    <span className="text-sm text-ink-500">
      {row.date_from && <bdi>{formatDate(row.date_from, locale)}</bdi>}
      {row.date_to && row.date_to !== row.date_from && <> {arrow(locale)} <bdi>{formatDate(row.date_to, locale)}</bdi></>}
      {row.hours > 0 && <> · <bdi dir="ltr">{clockTime(row.hour_from)}–{clockTime(row.hour_to)}</bdi> · <bdi>{t.hours.replace("{count}", String(row.hours))}</bdi></>}
      {row.days > 0 && <> · <bdi>{t.days.replace("{count}", String(row.days))}</bdi></>}
      {row.amount > 0 && <bdi>{formatMAD(row.amount, locale)}</bdi>}
      {row.months > 0 && <> · <bdi>{t.monthly.replace("{amount}", formatMAD(row.installment, locale)).replace("{count}", String(row.months))}</bdi></>}
      {row.event && <> · {(t.events as Record<string, string>)[row.event]}</>}
    </span>
  );
}

/** What the clock-in records say about the day of an overtime request. */
export function ClockRecords({ t, clocked }: { t: Dictionary["me"]; clocked: Clocked | null }) {
  if (!clocked) return <p className="text-sm text-warning-700">{t.noClock}</p>;
  return (
    <p className="text-sm text-ink-700">
      {t.clocked.replace("{in}", clocked.first_in || "—").replace("{out}", clocked.last_out || "—")
        .replace("{worked}", clockTime(clocked.worked / 60))}
      {clocked.extra !== null && <> {t.clockedExtra.replace("{extra}", clockTime(clocked.extra / 60))}</>}
    </p>
  );
}

async function Loaded<D>({ dict, locale, load, render }: Props<D>) {
  await connection();
  const t = dict.me;
  const note = (message: string) => <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{message}</p></Card>;
  if (!odooConfigured()) return note(t.unavailable);
  const session = await requireSession(locale);
  let data: D;
  try {
    data = await load(session.key);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 422)) return note(e.message);
    throw e;
  }
  return render(data, session);
}

type Props<D> = {
  dict: Dictionary; locale: Locale; path: string; active: "home" | "approvals";
  load: (key: string) => Promise<D>; render: (data: D, session: Session) => ReactNode;
};

/** The employee's own pages, made for a phone: no staff menu, so that portal accounts use them too. */
export function MePage<D>(props: Props<D>) {
  const { dict, locale, path, active } = props;
  const t = dict.me;
  const tab = (key: "home" | "approvals", href: string) => (
    <Link href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
      className={`rounded-lg px-3 py-1.5 text-sm ${active === key ? "bg-white font-semibold text-brand-700" : "text-white/90 hover:bg-white/10"}`}>
      {t.tabs[key]}
    </Link>
  );
  return (
    <main className="min-h-screen bg-sand-50 pb-10">
      <header className="bg-brand-700 px-4 py-3 text-white">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
          <h1 className="font-semibold">{t.title}</h1>
          <div className="flex flex-wrap items-center gap-1 text-sm">
            <InstallButton t={dict.pwa} compact className="hover:bg-white/10" />
            <PushButton t={dict.push} lang={locale} compact className="hover:bg-white/10" />
            {locales.filter((l) => l !== locale).map((l) => (
              <Link key={l} href={`/${l}${path}`} className="rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{localeMeta[l].label}</Link>
            ))}
            <Suspense><SignOut locale={locale} label={dict.app.logout} /></Suspense>
          </div>
        </div>
        <nav className="mx-auto mt-2 flex max-w-2xl gap-1">
          {tab("home", "/me")}
          {tab("approvals", "/me/approvals")}
          <Suspense><Back locale={locale} label={t.back} /></Suspense>
        </nav>
      </header>
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-4">
        <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
          <Loaded {...props} />
        </Suspense>
      </div>
    </main>
  );
}

async function SignOut({ locale, label }: { locale: Locale; label: string }) {
  await connection();
  return (
    <form action={logout}>
      <input type="hidden" name="lang" value={locale} />
      <button className="rounded-lg px-2 py-1 opacity-80 hover:bg-white/10">{label}</button>
    </form>
  );
}

/** Staff and teachers have other screens to go back to. */
async function Back({ locale, label }: { locale: Locale; label: string }) {
  const session = await requireSession(locale);
  if (session.portal) return null;
  const href = session.area === "teacher" ? `/${locale}/teacher` : `/${locale}`;
  return <Link href={href} className="ms-auto rounded-lg px-3 py-1.5 text-sm text-white/90 hover:bg-white/10">{label}</Link>;
}
