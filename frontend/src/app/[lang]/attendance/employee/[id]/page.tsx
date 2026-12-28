import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, inputClass } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getEmployeeMonth } from "@/lib/attendance";
import { OdooError } from "@/lib/odoo";
import { duration } from "@/lib/attendance-format";
import { formatDate } from "@/lib/format";
import { monthLabel, parsePeriod, periodKey, shiftPeriod } from "@/lib/payroll-query";
import { ActionForm } from "../../forms";
import { AttendancePage } from "../../guard";
import { StatusBadge } from "../../status";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AttendanceEmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  return (
    <AttendancePage dict={dict} locale={locale} tab="month" path="/attendance/month"
      load={async (key) => {
        const id = Number((await params).id);
        if (!Number.isInteger(id) || id <= 0) notFound();
        const period = parsePeriod((await searchParams).period);
        try {
          return { period, ...(await getEmployeeMonth(key, locale, id, period.year, period.month)) };
        } catch (e) {
          // An address typed by hand, or an employee of another company.
          if (e instanceof OdooError && (e.status === 404 || e.status === 422)) notFound();
          throw e;
        }
      }}
      render={({ period, employee, days }) => {
        const nav = "rounded-lg px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180";
        const to = (delta: number) => `/${locale}/attendance/employee/${employee.id}?period=${periodKey(shiftPeriod(period, delta))}`;
        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="me-auto text-xl font-bold">{employee.name}</h2>
              <Link href={to(-1)} aria-label={t.previous} className={nav}>‹</Link>
              <span className="min-w-36 text-center font-semibold capitalize">{monthLabel(period, locale)}</span>
              <Link href={to(1)} aria-label={t.next} className={nav}>›</Link>
            </div>
            <Card>
              <h3 className="mb-3 font-semibold">{t.correction.title}</h3>
              <ActionForm t={t} locale={locale} op="correct" hidden={{ employee_id: employee.id }} label={t.correction.add}>
                <label className="flex flex-col gap-1 text-sm">{t.date}<input type="date" name="date" required className={inputClass} /></label>
                <label className="flex flex-col gap-1 text-sm">{t.time}<input type="time" name="time" required className={inputClass} /></label>
                <label className="flex flex-col gap-1 text-sm">{t.direction}
                  <select name="direction" className={inputClass}><option value="in">{t.in}</option><option value="out">{t.out}</option></select>
                </label>
                <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">{t.reason}<input name="reason" required maxLength={200} className={inputClass} /></label>
              </ActionForm>
            </Card>
            {days.length === 0 && <Card><p className="text-sm text-ink-500">{t.empty}</p></Card>}
            {[...days].reverse().map((day) => (
              <Card key={day.date}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="font-semibold">{formatDate(day.date, locale)}</span>
                  <StatusBadge t={t} status={day.status} />
                  {day.worked > 0 && <span>{t.worked}: <bdi dir="ltr">{duration(day.worked)}</bdi></span>}
                  {day.late > 0 && <span className="text-danger-700">{t.late}: <bdi dir="ltr">{duration(day.late)}</bdi></span>}
                  {day.early > 0 && <span className="text-warning-700">{t.early}: <bdi dir="ltr">{duration(day.early)}</bdi></span>}
                </div>
                {day.punches.length > 0 && (
                  <ul className="mt-2 flex flex-col gap-1">
                    {day.punches.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
                        <bdi dir="ltr" className="font-mono font-semibold">{p.time}</bdi>
                        <span>{p.direction ? t[p.direction] : ""}</span>
                        <span className="text-ink-500">{t.origins[p.origin]}{p.origin === "phone" && ` · ${p.site}${p.distance ? ` · ${p.distance} ${t.metres}` : ""}`}</span>
                        <details className="ms-auto">
                          <summary className="cursor-pointer text-xs text-danger-700">{t.correction.cancel}</summary>
                          <ActionForm t={t} locale={locale} op="cancelPunch" hidden={{ punch_id: p.id }} label={t.correction.confirm} variant="secondary" className="mt-2 flex flex-wrap items-end gap-2">
                            <input name="reason" required maxLength={200} aria-label={t.reason} placeholder={t.reason} className={`${inputClass} w-56`} />
                          </ActionForm>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        );
      }} />
  );
}
