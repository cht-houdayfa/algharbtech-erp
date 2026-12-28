import Link from "next/link";
import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getMonth } from "@/lib/attendance";
import { duration } from "@/lib/attendance-format";
import { monthLabel, parsePeriod, periodKey, shiftPeriod } from "@/lib/payroll-query";
import { AttendancePage } from "../guard";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AttendanceMonthPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  return (
    <AttendancePage dict={dict} locale={locale} tab="month" path="/attendance/month"
      load={async (key) => {
        const period = parsePeriod((await searchParams).period);
        return { period, ...(await getMonth(key, locale, period.year, period.month)) };
      }}
      render={({ period, rows }) => {
        const nav = "rounded-lg px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180";
        const to = (delta: number) => `/${locale}/attendance/month?period=${periodKey(shiftPeriod(period, delta))}`;
        return (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2">
              <Link href={to(-1)} aria-label={t.previous} className={nav}>‹</Link>
              <h2 className="min-w-44 text-center text-lg font-semibold capitalize">{monthLabel(period, locale)}</h2>
              <Link href={to(1)} aria-label={t.next} className={nav}>›</Link>
            </div>
            <Card>
              {rows.length === 0 ? <p className="text-sm text-ink-500">{t.empty}</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-ink-500">
                      <tr>{[t.employee, t.presentDays, t.absentDays, t.incompleteDays, t.late, t.worked, t.extra].map((h) => <th key={h} className="px-2 py-2 text-start font-medium">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.employee_id} className="border-t border-sand-100">
                          <td className="px-2 py-2.5"><Link className="font-semibold text-brand-700 hover:underline" href={`/${locale}/attendance/employee/${r.employee_id}?period=${periodKey(period)}`}>{r.employee}</Link></td>
                          <td className="px-2">{r.present}</td>
                          <td className="px-2">{r.absent}</td>
                          <td className="px-2">{r.incomplete}</td>
                          <td className="px-2" dir="ltr">{duration(r.late) ? `${duration(r.late)} (${r.late_days})` : ""}</td>
                          <td className="px-2" dir="ltr">{duration(r.worked)}</td>
                          <td className="px-2" dir="ltr">{duration(r.extra)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-xs text-ink-500">{t.payrollNote}</p>
            </Card>
          </div>
        );
      }} />
  );
}
