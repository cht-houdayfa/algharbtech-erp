import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { getCompanySettings, getUsers, type SchoolAccounts } from "@/lib/settings";
import { CompanyForm, InviteForm, InviteStatus, LogoForm, RolesForm, UserButton } from "./settings-forms";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="settings" path="/settings">
      <h1 className="text-2xl font-bold">{dict.settings.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.settings.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <SettingsView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function SettingsView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.settings;
  const tab = (await searchParams).tab === "users" ? "users" : "company";
  const session = odooConfigured() ? await requireSession(locale) : null;
  const key = session?.key ?? null;
  let company;
  try {
    company = await getCompanySettings(locale, key);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    throw e;
  }
  const tabs = [["company", t.tabs.company], ...(company.can_edit ? [["users", t.tabs.users]] : [])] as const;
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex gap-2" aria-label={t.title}>
        {tabs.map(([k, label]) => (
          <Link key={k} href={`/${locale}/settings${k === "users" ? "?tab=users" : ""}`} aria-current={tab === k ? "page" : undefined}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k ? "bg-brand-700 text-white" : "bg-white ring-1 ring-sand-200 hover:bg-sand-100"}`}>
            {label}
          </Link>
        ))}
        {company.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
      </nav>
      {tab === "users" && company.can_edit
        ? <UsersView dict={dict} locale={locale} keyValue={key} />
        : <CompanyView dict={dict} locale={locale} company={company} />}
    </div>
  );
}

function CompanyView({ dict, locale, company }: { dict: Dictionary; locale: Locale; company: Awaited<ReturnType<typeof getCompanySettings>> }) {
  const t = dict.settings;
  const h = t.company.help;
  const sections = [
    { title: t.company.sections.identity, fields: [{ name: "name" }, { name: "ma_legal_form" }, { name: "ma_capital", kind: "number" as const, ltr: true, help: company.currency }] },
    { title: t.company.sections.address, fields: [{ name: "street" }, { name: "street2" }, { name: "city" }, { name: "zip", ltr: true },
      { name: "phone", ltr: true }, { name: "email", kind: "email" as const, ltr: true }, { name: "website", ltr: true }] },
    { title: t.company.sections.ids, fields: [{ name: "ma_ice", ltr: true, help: h.ma_ice }, { name: "ma_if", ltr: true }, { name: "ma_rc", ltr: true },
      { name: "ma_tp", ltr: true }, { name: "ma_cnss", ltr: true, help: h.ma_cnss }] },
    { title: t.company.sections.declarations, fields: [{ name: "ma_vat_regime", kind: "select" as const }, { name: "ma_vat_periodicity", kind: "select" as const },
      { name: "ma_dgi_commune_code", ltr: true, help: h.ma_dgi_commune_code }, { name: "ma_representative_last_name" },
      { name: "ma_representative_first_name" }, { name: "ma_representative_cin", ltr: true }] },
  ];
  return (
    <>
      {!company.can_edit && <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{t.readOnly}</p>}
      {company.can_edit && company.source === "odoo" && (
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{t.logo.title}</h2>
          <LogoForm t={t} locale={locale} hasLogo={company.has_logo} version={company.logo_version} />
        </Card>
      )}
      <Card>
        <CompanyForm t={t} locale={locale} values={company.values} fields={company.fields} selections={company.selections}
          sections={sections} canEdit={company.can_edit} />
      </Card>
    </>
  );
}

/** Teachers, bus crews and parents are invited from the school's screens: each account belongs to its record. */
function SchoolAccountsCard({ t, locale, counts }: { t: Dictionary["settings"]; locale: Locale; counts: SchoolAccounts }) {
  const s = t.users.school;
  const rows = [
    ["teachers", counts.teachers, "/school/teachers"],
    ["crew", counts.crew, "/school/transport"],
    ["parents", counts.parents, "/school/families"],
  ] as const;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{s.title}</h2>
      <p className="mt-1 mb-4 text-sm text-ink-500">{s.intro}</p>
      <ul className="flex flex-col gap-2">
        {rows.map(([k, n, href]) => (
          <li key={k} className="flex items-center justify-between gap-3 rounded-xl bg-sand-50 px-3 py-2 text-sm">
            <span>{s[k]} <Badge tone="neutral">{n}</Badge></span>
            <Link href={`/${locale}${href}`} className="font-semibold text-brand-700 hover:underline">{s.manage}</Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function UsersView({ dict, locale, keyValue }: { dict: Dictionary; locale: Locale; keyValue: string | null }) {
  const t = dict.settings;
  const data = await getUsers(locale, keyValue);
  const count = data.max_users
    ? t.users.count.replace("{n}", String(data.active_count)).replace("{max}", String(data.max_users))
    : t.users.countNoLimit.replace("{n}", String(data.active_count));
  const full = data.max_users > 0 && data.active_count >= data.max_users;
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="p-0 xl:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
          <h2 className="text-lg font-semibold">{t.users.title}</h2>
          <Badge tone={full ? "warning" : "neutral"}>{count}</Badge>
        </div>
        <ul className="mt-3 divide-y divide-sand-200">
          {data.users.map((u) => (
            <li key={u.id} className={`flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between ${u.active ? "" : "opacity-60"}`}>
              <div className="min-w-48">
                <p className="font-semibold"><bdi>{u.name}</bdi>{u.me && <span className="ms-2 text-xs text-ink-500">({t.users.you})</span>}</p>
                <p className="text-xs text-ink-500" dir="ltr">{u.login}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                  <Badge tone={!u.active ? "neutral" : u.pending ? "warning" : "success"}>
                    {!u.active ? t.users.status.inactive : u.pending ? t.users.status.pending : t.users.status.active}
                  </Badge>
                  {u.last_login && t.users.lastLogin.replace("{date}", formatDate(u.last_login.slice(0, 10), locale))}
                </p>
                {u.active && u.pending && !u.me && <div className="mt-1"><InviteStatus t={t} s={dict.share} locale={locale} id={u.id} invite={u.invite} /></div>}
                {u.teacher && (
                  <p className="mt-2 text-xs">
                    <Badge tone="brand">{t.users.school.teacher}</Badge>{" "}
                    <Link href={`/${locale}/school/teachers`} className="font-semibold text-brand-700 hover:underline">{t.users.school.manage}</Link>
                  </p>
                )}
              </div>
              <div className="flex-1">
                {u.active
                  ? <RolesForm t={t} locale={locale} id={u.id} available={data.roles} selected={u.roles} teacher={u.teacher} />
                  : <p className="text-sm text-ink-500">{u.roles.map((r) => t.roles[r]).join("، ") || "—"}</p>}
              </div>
              {!u.me && (
                <div className="flex flex-col gap-2 lg:items-end">
                  {u.active && u.pending && <UserButton t={t} s={dict.share} locale={locale} id={u.id} name={u.name} kind="link" />}
                  <UserButton t={t} s={dict.share} locale={locale} id={u.id} name={u.name} kind={u.active ? "deactivate" : "reactivate"} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{t.users.inviteTitle}</h2>
          {full
            ? <p className="text-sm text-warning-700">{t.users.full} <Link href={`/${locale}/subscription`} className="font-semibold underline">{t.users.changePlan}</Link></p>
            : <InviteForm t={t} s={dict.share} locale={locale} available={data.roles} teachers={data.teachers} />}
        </Card>
        {data.school_accounts && <SchoolAccountsCard t={t} locale={locale} counts={data.school_accounts} />}
      </div>
    </div>
  );
}
