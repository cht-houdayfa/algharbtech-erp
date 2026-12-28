import Link from "next/link";
import { Card, inputClass } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getOverview } from "@/lib/attendance";
import { duration } from "@/lib/attendance-format";
import { formatDate } from "@/lib/format";
import { ActionForm } from "./forms";
import { AttendancePage } from "./guard";
import { StatusBadge } from "./status";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AttendanceDayPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  return (
    <AttendancePage dict={dict} locale={locale} tab="day" path="/attendance"
      load={async (key) => {
        const date = String((await searchParams).date ?? "");
        return getOverview(key, locale, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined);
      }}
      render={(data) => {
        const count = (status: string) => data.rows.filter((r) => r.status === status).length;
        const shift = (days: number) => new Date(Date.parse(data.date) + days * 86400000).toISOString().slice(0, 10);
        const nav = "rounded-lg px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180";
        return (
          <div className="flex flex-col gap-5">
            {!data.features.devices && !data.features.mobile && <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.notSubscribed}</p>}
            {!data.has_schedule && <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.noSchedule} <Link className="font-semibold underline" href={`/${locale}/attendance/settings`}>{t.tabs.settings}</Link></p>}
            {data.pending > 0 && <Link href={`/${locale}/attendance/requests`} className="rounded-xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-700">{t.pending.replace("{n}", String(data.pending))}</Link>}
            <div className="flex items-center gap-2">
              <Link href={`/${locale}/attendance?date=${shift(-1)}`} aria-label={t.previous} className={nav}>‹</Link>
              <h2 className="min-w-40 text-center text-lg font-semibold">{formatDate(data.date, locale)}</h2>
              {data.date < data.today && <Link href={`/${locale}/attendance?date=${shift(1)}`} aria-label={t.next} className={nav}>›</Link>}
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              {(["present", "incomplete", "absent", "expected"] as const).map((status) => (
                <Card key={status}><p className="text-sm text-ink-500">{t.status[status]}</p><p className="mt-1 text-2xl font-bold">{count(status)}</p></Card>
              ))}
            </div>
            <Card>
              {data.rows.length === 0 ? <p className="text-sm text-ink-500">{t.empty}</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-ink-500">
                      <tr>{[t.employee, t.state, t.firstIn, t.lastOut, t.worked, t.late].map((h) => <th key={h} className="px-2 py-2 text-start font-medium">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r) => (
                        <tr key={r.employee_id} className="border-t border-sand-100">
                          <td className="px-2 py-2.5">
                            <Link className="font-semibold text-brand-700 hover:underline" href={`/${locale}/attendance/employee/${r.employee_id}?period=${data.date.slice(0, 7)}`}>{r.employee}</Link>
                          </td>
                          <td className="px-2"><StatusBadge t={t} status={r.status} /></td>
                          <td className="px-2" dir="ltr">{r.first_in || "—"}</td>
                          <td className="px-2" dir="ltr">{r.last_out || "—"}</td>
                          <td className="px-2" dir="ltr">{duration(r.worked) || "—"}</td>
                          <td className="px-2 text-danger-700" dir="ltr">{duration(r.late)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            {data.unknown.length > 0 && (
              <Card>
                <h2 className="font-semibold">{t.unknown.title}</h2>
                <p className="mb-3 text-sm text-ink-500">{t.unknown.intro}</p>
                <ul className="flex flex-col gap-3">
                  {data.unknown.map((u) => (
                    <li key={u.code}>
                      <ActionForm t={t} locale={locale} op="assign" hidden={{ code: u.code }} label={t.unknown.assign} variant="secondary">
                        <span className="w-44 self-center text-sm"><bdi dir="ltr" className="font-semibold">{u.code}</bdi> · {t.unknown.readings.replace("{n}", String(u.count))}</span>
                        <select name="employee_id" required defaultValue="" aria-label={t.employee} className={`${inputClass} max-w-xs`}>
                          <option value="" disabled>{t.employee}</option>
                          {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                        </select>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        );
      }} />
  );
}
