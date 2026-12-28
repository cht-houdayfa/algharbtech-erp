import { Card, inputClass } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/config";
import { getSetup, type Schedule, type Setup } from "@/lib/attendance";
import { hourToTime } from "@/lib/attendance-format";
import { formatDateTime } from "@/lib/format";
import { ActionForm, PositionFields, SourceForm } from "../forms";
import { AttendancePage } from "../guard";

type T = Dictionary["attendance"];

function ScheduleFields({ t, s }: { t: T; s?: Schedule }) {
  const days = s?.days ?? [0, 1, 2, 3, 4];
  const field = (label: string, name: string, type: string, value: string | number) => (
    <label className="flex flex-col gap-1 text-sm">{label}<input name={name} type={type} required min={0} defaultValue={value} className={`${inputClass} w-36`} /></label>
  );
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">{t.settings.name}<input name="name" required maxLength={100} defaultValue={s?.name ?? ""} className={inputClass} /></label>
      {field(t.settings.start, "start", "time", hourToTime(s?.start ?? 8.5))}
      {field(t.settings.end, "end", "time", hourToTime(s?.end ?? 17.5))}
      {field(t.settings.break, "break", "number", s?.break ?? 60)}
      {field(t.settings.grace, "grace", "number", s?.grace ?? 10)}
      <fieldset className="flex w-full flex-wrap gap-3 text-sm">
        {t.weekdays.map((label, i) => (
          <label key={label} className="flex items-center gap-1"><input type="checkbox" name="days" value={i} defaultChecked={days.includes(i)} />{label}</label>
        ))}
        <label className="flex items-center gap-1 font-semibold"><input type="checkbox" name="default" defaultChecked={s ? s.default : true} />{t.settings.default}</label>
      </fieldset>
    </>
  );
}

function View({ t, locale, data }: { t: T; locale: Locale; data: Setup }) {
  const remove = (kind: string, id: number) => (
    <ActionForm t={t} locale={locale} op="archive" hidden={{ kind, id }} label={t.settings.remove} variant="ghost" confirm={t.settings.removeConfirm} />
  );
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <h2 className="mb-3 font-semibold">{t.settings.schedules}</h2>
        {data.schedules.map((s) => (
          <div key={s.id} className="mb-4 flex flex-wrap items-end gap-2 border-b border-sand-100 pb-4">
            <ActionForm t={t} locale={locale} op="schedule" hidden={{ id: s.id }} label={t.save} variant="secondary"><ScheduleFields t={t} s={s} /></ActionForm>
            {remove("schedule", s.id)}
          </div>
        ))}
        <details open={!data.schedules.length}>
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">{t.settings.addSchedule}</summary>
          <ActionForm t={t} locale={locale} op="schedule" label={t.save} className="mt-3 flex flex-wrap items-end gap-2"><ScheduleFields t={t} /></ActionForm>
        </details>
      </Card>
      {data.features.mobile && (
        <Card>
          <h2 className="font-semibold">{t.settings.sites}</h2>
          <p className="mb-3 text-sm text-ink-500">{t.settings.sitesHelp}</p>
          {[...data.sites, undefined].map((s) => (
            <div key={s?.id ?? "new"} className="mb-4 flex flex-wrap items-end gap-2">
              <ActionForm t={t} locale={locale} op="site" hidden={s ? { id: s.id } : undefined} label={s ? t.save : t.settings.addSite} variant={s ? "secondary" : "primary"}>
                <label className="flex flex-col gap-1 text-sm">{t.settings.name}<input name="name" required maxLength={100} defaultValue={s?.name ?? ""} className={inputClass} /></label>
                <PositionFields t={t} latitude={s?.latitude} longitude={s?.longitude} />
                <label className="flex flex-col gap-1 text-sm">{t.settings.radius}<input name="radius" type="number" required min={30} max={2000} defaultValue={s?.radius ?? 100} className={`${inputClass} w-28`} /></label>
              </ActionForm>
              {s && remove("site", s.id)}
            </div>
          ))}
        </Card>
      )}
      {data.features.devices && (
        <Card>
          <h2 className="font-semibold">{t.settings.devices}</h2>
          <p className="mb-2 text-sm text-ink-500">{t.settings.devicesHelp}</p>
          <pre dir="ltr" className="mb-4 overflow-x-auto rounded-xl bg-sand-100 p-3 text-xs">{`POST /api/attendance/punches\nAuthorization: Bearer <${t.settings.token}>\n{"punches": [{"code": "12", "at": "2026-12-28 08:31:00", "direction": "in"}]}`}</pre>
          <ul className="mb-4 flex flex-col gap-2 text-sm">
            {data.sources.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3">
                <span className="font-semibold">{s.name}</span>
                <span className="text-ink-500">{s.last_seen ? `${t.settings.lastSeen} ${formatDateTime(s.last_seen, locale)}` : t.settings.never}</span>
                <span className="ms-auto">{remove("source", s.id)}</span>
              </li>
            ))}
          </ul>
          <SourceForm t={t} locale={locale} />
        </Card>
      )}
    </div>
  );
}

export default async function AttendanceSettingsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <AttendancePage dict={dict} locale={locale} tab="settings" path="/attendance/settings"
      load={(key) => getSetup(key, locale)}
      render={(data) => <View t={dict.attendance} locale={locale} data={data} />} />
  );
}
