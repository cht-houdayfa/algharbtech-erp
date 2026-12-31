import Link from "next/link";
import { FilterForm } from "@/components/filter-form";
import { Pagination } from "@/components/pagination";
import { Card, inputClass } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getEmployees } from "@/lib/attendance";
import { employeeHref, parseEmployeeSearch } from "@/lib/employee-query";
import { AttendancePage } from "../guard";
import { CodesFile } from "./codes-file";
import { EmployeesTable } from "./table";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AttendanceEmployeesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  const e = t.employees;
  const base = `/${locale}/attendance/employees`;
  const filter = `${inputClass} !w-auto !py-2`;
  return (
    <AttendancePage dict={dict} locale={locale} tab="employees" path="/attendance/employees"
      load={async (key) => {
        const { filters, page } = parseEmployeeSearch(await searchParams);
        return { filters, ...(await getEmployees(key, locale, filters, page)) };
      }}
      render={({ filters, rows, total, page, page_size, counts, features, schedules, departments }) => {
        if (!counts.all) return <Card><p className="text-sm text-ink-500">{e.none}</p></Card>;
        const chips: [string, number, string, boolean][] = [
          [e.all, counts.all, base, Object.keys(filters).length === 0],
          [e.withoutNumber, counts.no_code, employeeHref(base, { no_code: true }), !!filters.no_code],
          ...(features.mobile ? [[e.withPhone, counts.mobile, employeeHref(base, { phone: "on" }), filters.phone === "on"] as [string, number, string, boolean]] : []),
        ];
        const view = employeeHref(base, filters, page);
        return (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {chips.map(([label, n, href, active]) => (
                <Link key={label} href={href} aria-current={active ? "true" : undefined}
                  className={`rounded-xl bg-white px-4 py-2 ring-1 ${active ? "ring-2 ring-brand-500" : "ring-sand-200 hover:ring-brand-300"}`}>
                  <span className="block text-xs text-ink-500">{label}</span>
                  <span className="text-xl font-bold">{n}</span>
                </Link>
              ))}
            </div>
            <CodesFile t={t} locale={locale} filters={filters} />
            <Card>
              {/* The key puts the fields back in line with the address after a chip or "back". */}
              <FilterForm key={`find:${employeeHref(base, filters)}`} action={base}>
                <input type="search" name="q" defaultValue={filters.q ?? ""} placeholder={e.search} aria-label={e.search} className={`${inputClass} !py-2 sm:!w-64`} />
                <select name="dept" defaultValue={filters.department_id ?? ""} aria-label={e.department} className={filter}>
                  <option value="">{e.allDepartments}</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <select name="hours" defaultValue={filters.schedule ?? ""} aria-label={e.schedule} className={filter}>
                  <option value="">{e.allSchedules}</option>
                  <option value="default">{e.defaultSchedule}</option>
                  {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {features.mobile && (
                  <select name="phone" defaultValue={filters.phone ?? ""} aria-label={e.phoneColumn} className={filter}>
                    <option value="">{e.allPhones}</option>
                    <option value="off">{e.phoneOff}</option>
                    <option value="on">{e.phoneOpen}</option>
                    <option value="registered">{e.phoneRegistered}</option>
                  </select>
                )}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="nocode" value="1" defaultChecked={filters.no_code} className="size-4" />{e.withoutNumber}</label>
                <button className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{e.searchButton}</button>
              </FilterForm>
              <p className="my-3 text-sm text-ink-500">{e.count.replace("{n}", String(total))}</p>
              <EmployeesTable key={`table:${view}`} t={t} share={dict.share} locale={locale} rows={rows} total={total} filters={filters}
                schedules={schedules} departments={departments} mobile={features.mobile} />
              <Pagination page={page} pages={Math.max(1, Math.ceil(total / page_size))} href={(to) => employeeHref(base, filters, to)}
                previous={t.previous} next={t.next} label={e.page} />
            </Card>
          </div>
        );
      }} />
  );
}
