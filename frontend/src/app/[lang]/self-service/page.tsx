import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getChains, getHolidays, getHrEmployees, getHrRequests, type ApproverKind } from "@/lib/selfservice";
import { isMoneyCode } from "@/lib/selfservice-codes";
import { requireSession } from "@/lib/session";
import { arrow, StateBadge, Summary } from "../me/common";
import { ActionForm, InviteForm } from "../me/forms";

const KINDS: ApproverKind[] = ["manager", "department", "hr", "accounting", "director", "user"];

/** What human resources follow and set up: requests, employees' accounts and balances, approval chains, holidays. */
export default async function SelfServicePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.me;
  return (
    <Shell locale={locale} dict={dict} active="selfService" path="/self-service">
      <h1 className="text-2xl font-bold">{dict.nav.selfService}</h1>
      <p className="mb-2 mt-1 max-w-3xl text-sm text-ink-500">{t.hrIntro}</p>
      <Link href={`/${locale}/me`} className="mb-6 inline-block text-sm font-semibold text-brand-700 underline">{t.mine}</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Hr dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Hr({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.me;
  const note = (message: string) => <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{message}</p></Card>;
  if (!odooConfigured()) return note(t.unavailable);
  const session = await requireSession(locale);
  const year = new Date().getFullYear();
  let data;
  try {
    const [requests, employees, chains, holidays, nextHolidays] = await Promise.all([
      getHrRequests(session.key, locale), getHrEmployees(session.key, locale), getChains(session.key, locale),
      getHolidays(session.key, locale, year), getHolidays(session.key, locale, year + 1),
    ]);
    data = { requests, employees, chains, holidays: [...holidays, ...nextHolidays] };
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 422)) return note(e.message);
    throw e;
  }
  const { requests, employees, chains, holidays } = data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-2 font-semibold">{t.allRequests}</h2>
        {requests.length === 0 ? <p className="text-sm text-ink-500">{t.noRequests}</p> : (
          <ul className="max-h-96 divide-y divide-sand-100 overflow-y-auto">
            {requests.map((row) => (
              <li key={row.id}>
                <Link href={`/${locale}/me/requests/${row.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span><span className="font-medium"><bdi>{row.employee}</bdi> · {row.type}</span> <Summary t={t} locale={locale} row={row} /></span>
                  <span className="flex items-center gap-2">
                    {row.waiting_for.length > 0 && <span className="text-xs text-ink-500">{t.waitingFor} <bdi>{row.waiting_for.join("، ")}</bdi></span>}
                    <StateBadge t={t} state={row.state} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">{t.employees}</h2>
        <p className="mb-3 text-sm text-ink-500">{t.employeesHelp}</p>
        <ul className="divide-y divide-sand-100">
          {employees.map((e) => (
            <li key={e.id} className="py-3">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium"><bdi>{e.name}</bdi> <bdi className="font-normal text-ink-500">{e.job}</bdi></span>
                  <span className="flex items-center gap-2">
                    <span className="text-ink-500">{t.days.replace("{count}", String(e.balance))}</span>
                    <Badge tone={e.state === "active" ? "success" : e.state === "invited" ? "warning" : "neutral"}>{t.accounts[e.state]}</Badge>
                  </span>
                </summary>
                <div className="mt-3 flex flex-col gap-3">
                  <ActionForm t={t} locale={locale} op="employee" hidden={{ employee_id: e.id }} label={t.save} variant="secondary" className="grid items-end gap-2 sm:grid-cols-4">
                    <label className="flex flex-col gap-1 text-sm">
                      <span>{t.approvers.manager}</span>
                      <select name="manager_id" key={String(e.manager_id)} defaultValue={e.manager_id || ""} className={inputClass}>
                        <option value="">{t.nobody}</option>
                        {employees.filter((m) => m.id !== e.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span>{t.opening}</span>
                      <input name="opening" inputMode="decimal" className={inputClass} />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span>{t.openingDate}</span>
                      <input type="date" name="opening_date" max={today} className={inputClass} />
                    </label>
                  </ActionForm>
                  {!e.staff && <InviteForm t={t} share={dict.share} locale={locale} employeeId={e.id} name={e.name} phone={e.phone}
                    label={e.state === "none" ? t.invite : t.newLink} />}
                  {e.staff && <p className="text-sm text-ink-500">{t.staffAccount.replace("{login}", e.login)}</p>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">{t.chains}</h2>
        <p className="mb-3 text-sm text-ink-500">{t.chainsHelp}</p>
        {chains.can_edit && (
          <ActionForm t={t} locale={locale} op="advanceLimit" label={t.save} variant="secondary" className="mb-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span>{t.advanceSalaries}</span>
              <input name="salaries" inputMode="decimal" key={chains.advance_max_salaries} defaultValue={chains.advance_max_salaries} className={`${inputClass} !w-32`} />
            </label>
          </ActionForm>
        )}
        {chains.types.map((type) => (
          <details key={type.id} className="border-t border-sand-100 py-3">
            <summary className="cursor-pointer text-sm">
              <span className="font-medium">{type.name}</span>
              <span className="text-ink-500"> · {type.steps.map((s) => t.approvers[s.kind] + (s.min_days ? ` (> ${s.min_days})` : "") + (s.min_amount ? ` (> ${formatMAD(s.min_amount, locale)})` : "")).join(` ${arrow(locale)} `)}</span>
              {!type.active && <> <Badge>{t.off}</Badge></>}
            </summary>
            {chains.can_edit && (
              <ActionForm t={t} locale={locale} op="chain" hidden={{ type_id: type.id }} label={t.save} variant="secondary" className="mt-3 flex flex-col items-stretch gap-2 [&>button]:self-start">
                {[0, 1, 2, 3].map((i) => {
                  const step = type.steps[i];
                  return (
                    <div key={i} className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_1fr]">
                      <select name={`kind_${i}`} key={step?.kind ?? "none"} defaultValue={step?.kind ?? ""} aria-label={`${t.step} ${i + 1}`} className={inputClass}>
                        <option value="">{t.noStep}</option>
                        {KINDS.map((kind) => <option key={kind} value={kind}>{t.approvers[kind]}</option>)}
                      </select>
                      <select name={`user_${i}`} key={String(step?.user_id)} defaultValue={step?.user_id || ""} aria-label={t.approvers.user} className={inputClass}>
                        <option value="">{t.approvers.user}…</option>
                        {chains.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                      {isMoneyCode(type.code)
                        ? <input name={`amount_${i}`} inputMode="decimal" defaultValue={step?.min_amount || ""} placeholder={t.aboveAmount} aria-label={t.aboveAmount} className={inputClass} />
                        : <input name={`days_${i}`} inputMode="decimal" defaultValue={step?.min_days || ""} placeholder={t.aboveDays} aria-label={t.aboveDays} className={inputClass} />}
                      <input name={`hours_${i}`} inputMode="numeric" defaultValue={step?.remind_hours ?? 48} aria-label={t.remindHours} title={t.remindHours} className={inputClass} />
                    </div>
                  );
                })}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={type.active} /> {t.active}</label>
              </ActionForm>
            )}
          </details>
        ))}
      </Card>

      <Card>
        <h2 className="font-semibold">{t.holidays}</h2>
        <p className="mb-3 text-sm text-ink-500">{t.holidaysHelp}</p>
        <ul className="mb-3 grid gap-1 text-sm sm:grid-cols-2">
          {holidays.filter((h) => h.date >= today).map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2">
              <span><bdi>{h.date}</bdi> · <bdi>{h.name}</bdi></span>
              {chains.can_edit && <ActionForm t={t} locale={locale} op="holidayRemove" hidden={{ holiday_id: h.id }} label={t.remove} variant="ghost" />}
            </li>
          ))}
        </ul>
        {chains.can_edit && (
          <ActionForm t={t} locale={locale} op="holidayAdd" label={t.add} variant="secondary">
            <input type="date" name="date" required aria-label={t.from} className={`${inputClass} !w-auto`} />
            <input name="name" required maxLength={80} placeholder={t.holidayName} aria-label={t.holidayName} className={`${inputClass} !w-60`} />
          </ActionForm>
        )}
      </Card>
    </div>
  );
}
