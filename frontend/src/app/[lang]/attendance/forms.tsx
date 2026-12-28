"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";
import { InviteShare } from "@/components/invite-share";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { attendanceAction, type ActionState } from "./actions";

type T = Dictionary["attendance"];

function useAttendance() {
  return useActionState<ActionState, FormData>(attendanceAction, {});
}

function Failure({ error }: { error?: string }) {
  return error ? <p role="alert" className="w-full rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p> : null;
}

/** A form of the attendance screens: its fields are the children; Odoo's answer shows under it. */
export function ActionForm({ t, locale, op, hidden, label, variant = "primary", confirm, className, children }: {
  t: T; locale: Locale; op: string; hidden?: Record<string, string | number>; label: string;
  variant?: "primary" | "secondary" | "ghost"; confirm?: string; className?: string; children?: ReactNode;
}) {
  const [state, action, pending] = useAttendance();
  return (
    // Submitted by hand so that what was typed stays in the fields when Odoo refuses it.
    <form className={className ?? "flex flex-wrap items-end gap-2"} onSubmit={(e) => {
      e.preventDefault();
      if (confirm && !window.confirm(confirm)) return;
      const data = new FormData(e.currentTarget);
      startTransition(() => action(data));
    }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="op" value={op} />
      {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      {state.done && !pending && <span role="status" className="self-center text-sm text-success-700">✓ {t.saved}</span>}
      <Failure error={state.error} />
    </form>
  );
}

/** Opens phone clock-in to an employee and shows the link to send them. */
export function InviteForm({ t, share, locale, employeeId, name, label }: {
  t: T; share: Dictionary["share"]; locale: Locale; employeeId: number; name: string; label: string;
}) {
  const [state, action, pending] = useAttendance();
  return (
    <div className="flex flex-col gap-2">
      <form action={action}>
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="op" value="invite" />
        <input type="hidden" name="employee_id" value={employeeId} />
        <Button variant="secondary" disabled={pending}>{pending ? t.working : label}</Button>
      </form>
      {state.url && (
        <div className="max-w-md rounded-xl bg-sand-100 p-3">
          <p className="mb-2 text-xs text-ink-700">{t.employees.loginIs} <bdi dir="ltr" className="font-semibold">{state.login}</bdi></p>
          <InviteShare t={share} locale={locale} url={state.url} name={name} phone={state.login} />
        </div>
      )}
      <Failure error={state.error} />
    </div>
  );
}

export function SourceForm({ t, locale }: { t: T; locale: Locale }) {
  const [state, action, pending] = useAttendance();
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="op" value="source" />
        <label className="flex flex-col gap-1 text-sm">{t.settings.deviceName}<input name="name" required maxLength={100} className={inputClass} /></label>
        <Button disabled={pending}>{pending ? t.working : t.settings.addDevice}</Button>
      </form>
      {state.token && (
        <div className="rounded-xl bg-warning-100 p-3 text-sm text-warning-700">
          <p className="font-semibold">{t.settings.tokenOnce}</p>
          <input readOnly dir="ltr" value={state.token} aria-label={t.settings.token} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} mt-2 font-mono text-xs`} />
        </div>
      )}
      <Failure error={state.error} />
    </div>
  );
}

/** The site's position, typed or taken from the phone or computer of the person setting it up. */
export function PositionFields({ t, latitude, longitude }: { t: T; latitude?: number; longitude?: number }) {
  const [value, setValue] = useState({ lat: latitude?.toString() ?? "", lon: longitude?.toString() ?? "" });
  const [failed, setFailed] = useState(false);
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">{t.settings.latitude}
        <input name="latitude" required dir="ltr" inputMode="decimal" value={value.lat} onChange={(e) => setValue({ ...value, lat: e.target.value })} className={`${inputClass} w-36`} />
      </label>
      <label className="flex flex-col gap-1 text-sm">{t.settings.longitude}
        <input name="longitude" required dir="ltr" inputMode="decimal" value={value.lon} onChange={(e) => setValue({ ...value, lon: e.target.value })} className={`${inputClass} w-36`} />
      </label>
      <Button type="button" variant="secondary" onClick={() => {
        setFailed(false);
        navigator.geolocation?.getCurrentPosition(
          (p) => setValue({ lat: p.coords.latitude.toFixed(6), lon: p.coords.longitude.toFixed(6) }),
          () => setFailed(true), { enableHighAccuracy: true, timeout: 20000 });
      }}>{t.settings.useHere}</Button>
      {failed && <span className="text-sm text-danger-700">{t.settings.noPosition}</span>}
    </>
  );
}

export function ImportForm({ t, locale }: { t: T; locale: Locale }) {
  const [state, action, pending] = useAttendance();
  const [file, setFile] = useState<File | null>(null);
  const summary = state.summary;
  const errors = t.import.errors as Record<string, string>;
  const send = (commit: boolean) => {
    if (!file) return;
    const data = new FormData();
    data.set("lang", locale);
    data.set("op", "import");
    data.set("file", file);
    data.set("commit", commit ? "1" : "0");
    startTransition(() => action(data));
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".csv,.txt,.dat,.xlsx" aria-label={t.import.file} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <Button variant="secondary" disabled={pending || !file} onClick={() => send(false)}>{pending ? t.working : t.import.check}</Button>
      </div>
      <Failure error={state.error} />
      {summary && !summary.ok && <Failure error={errors[summary.error ?? ""] ?? errors.file_unreadable} />}
      {summary?.ok && (
        <div className="flex flex-col gap-2 rounded-xl bg-sand-100 p-4 text-sm">
          {summary.committed ? (
            <p role="status" className="font-semibold text-success-700">
              {t.import.done.replace("{added}", String(summary.added)).replace("{duplicates}", String(summary.duplicates)).replace("{rejected}", String(summary.rejected))}
            </p>
          ) : (
            <p className="font-semibold">
              {t.import.found.replace("{n}", String(summary.count))}
              {summary.first && <> <bdi dir="ltr">{summary.first} → {summary.last}</bdi></>}
            </p>
          )}
          {!!summary.unknown?.length && <p>{t.import.unknown} <bdi dir="ltr">{summary.unknown.join(", ")}</bdi></p>}
          {!!summary.error_count && (
            <p className="text-warning-700">
              {t.import.badLines.replace("{n}", String(summary.error_count))} <bdi dir="ltr">{summary.errors?.slice(0, 10).map((e) => e.line).join(", ")}</bdi>
            </p>
          )}
          {!summary.committed && !!summary.count && <Button className="self-start" disabled={pending} onClick={() => send(true)}>{pending ? t.working : t.import.record}</Button>}
        </div>
      )}
    </div>
  );
}
