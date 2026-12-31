import { FilterForm } from "@/components/filter-form";
import { Pagination } from "@/components/pagination";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { ACCOUNT_FILTERS, employeeHref, type EmployeeFilters } from "@/lib/employee-query";
import type { HrEmployees } from "@/lib/selfservice";
import { ActionForm, InviteForm } from "../me/forms";
import { ManagerPicker } from "./manager-picker";

/** Employees' accounts, managers and leave balances, one page at a time. */
export function Employees({ dict, locale, found, filters, today }: {
  dict: Dictionary; locale: Locale; found: HrEmployees; filters: EmployeeFilters; today: string;
}) {
  const t = dict.me;
  const list = t.list;
  const base = `/${locale}/self-service`;
  const select = `${inputClass} !w-auto !py-2`;
  const view = employeeHref(base, filters);
  return (
    <Card>
      <h2 className="font-semibold">{t.employees}</h2>
      <p className="mb-3 text-sm text-ink-500">{t.employeesHelp}</p>
      <FilterForm key={view} action={base}>
        <input type="search" name="q" defaultValue={filters.q ?? ""} placeholder={list.search} aria-label={list.search} className={`${inputClass} !py-2 sm:!w-64`} />
        <select name="dept" defaultValue={filters.department_id ?? ""} aria-label={list.allDepartments} className={select}>
          <option value="">{list.allDepartments}</option>
          {found.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select name="account" defaultValue={filters.account ?? ""} aria-label={list.allAccounts} className={select}>
          <option value="">{list.allAccounts}</option>
          {ACCOUNT_FILTERS.map((state) => <option key={state} value={state}>{t.accounts[state]}</option>)}
        </select>
        <button className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{list.searchButton}</button>
      </FilterForm>
      <p className="mt-3 text-sm text-ink-500">{list.count.replace("{n}", String(found.total))}</p>
      {found.rows.length === 0 && <p className="py-8 text-center text-sm text-ink-500">{list.noMatch}</p>}
      <ul className="divide-y divide-sand-100">
        {found.rows.map((e) => (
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
                  <ManagerPicker key={String(e.manager_id)} locale={locale} employeeId={e.id} label={t.approvers.manager} nobody={t.nobody}
                    initial={e.manager_id ? { id: e.manager_id, name: e.manager } : null} />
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
      <Pagination page={found.page} pages={Math.max(1, Math.ceil(found.total / found.page_size))} href={(to) => employeeHref(base, filters, to)}
        previous={list.previous} next={list.next} label={list.page} />
    </Card>
  );
}
