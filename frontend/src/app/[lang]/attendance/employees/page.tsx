import { Badge, Card, inputClass } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getEmployees } from "@/lib/attendance";
import { ActionForm, InviteForm } from "../forms";
import { AttendancePage } from "../guard";

export default async function AttendanceEmployeesPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  const e = t.employees;
  return (
    <AttendancePage dict={dict} locale={locale} tab="employees" path="/attendance/employees"
      load={(key) => getEmployees(key, locale)}
      render={({ rows, features, schedules }) => (
        <div className="flex flex-col gap-4">
          {rows.length === 0 && <Card><p className="text-sm text-ink-500">{e.none}</p></Card>}
          {rows.map((r) => (
            <Card key={r.id}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{r.name}</h2>
                <span className="text-sm text-ink-500">{r.job}</span>
                {r.mobile && <Badge tone={r.phone_registered ? "success" : "brand"}>{r.phone_registered ? e.phoneRegistered : e.phoneOpen}</Badge>}
              </div>
              <ActionForm t={t} locale={locale} op="employee" hidden={{ employee_id: r.id }} label={t.save} variant="secondary">
                <label className="flex flex-col gap-1 text-sm">{e.schedule}
                  <select name="schedule_id" defaultValue={r.schedule_id || ""} className={inputClass}>
                    <option value="">{e.defaultSchedule}</option>
                    {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">{e.badge}<input name="code" dir="ltr" maxLength={64} defaultValue={r.codes[0] ?? ""} className={`${inputClass} w-36`} /></label>
              </ActionForm>
              {features.mobile && (
                <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-sand-100 pt-3">
                  <InviteForm t={t} share={dict.share} locale={locale} employeeId={r.id} name={r.name} label={!r.mobile ? e.openPhone : e.link} />
                  {r.phone_registered && <ActionForm t={t} locale={locale} op="resetPhone" hidden={{ employee_id: r.id }} label={e.resetPhone} variant="ghost" confirm={e.resetConfirm} />}
                  {r.mobile && <ActionForm t={t} locale={locale} op="disableMobile" hidden={{ employee_id: r.id }} label={e.closePhone} variant="ghost" confirm={e.closeConfirm} />}
                </div>
              )}
            </Card>
          ))}
        </div>
      )} />
  );
}
