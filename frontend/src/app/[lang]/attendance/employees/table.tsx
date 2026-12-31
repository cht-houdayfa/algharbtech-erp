"use client";

import Link from "next/link";
import { Fragment, useState, useTransition } from "react";
import { waNumber } from "@/components/invite-share";
import { Badge, Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { EmployeeRow, Schedule } from "@/lib/attendance";
import { sheetCsv, type EmployeeFilters } from "@/lib/employee-query";
import { attendanceAction } from "../actions";
import { ActionForm, InviteForm } from "../forms";
import { bulkDepartment, bulkDisable, bulkInvite, bulkSchedule, selectAll, type Invited, type Skipped } from "./actions";

const INVITE_BATCH = 20;
const field = `${inputClass} !py-1.5`;
const small = "!px-3 !py-1.5";

type Props = {
  t: Dictionary["attendance"]; share: Dictionary["share"]; locale: Locale; rows: EmployeeRow[]; total: number;
  filters: EmployeeFilters; schedules: Schedule[]; departments: { id: number; name: string }[]; mobile: boolean;
};

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One employee per line: working hours and device number are changed in place; Enter saves and goes to the next. */
function Row({ t, share, locale, row, schedules, mobile, checked, onCheck }: {
  t: Props["t"]; share: Props["share"]; locale: Locale; row: EmployeeRow; schedules: Schedule[]; mobile: boolean;
  checked: boolean; onCheck: (on: boolean) => void;
}) {
  const e = t.employees;
  const saved = { schedule: String(row.schedule_id || ""), code: row.codes[0] ?? "" };
  const [value, setValue] = useState(saved);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const dirty = value.schedule !== saved.schedule || value.code.trim() !== saved.code;
  const save = () => {
    if (!dirty) return;
    const form = new FormData();
    form.set("lang", locale);
    form.set("op", "employee");
    form.set("employee_id", String(row.id));
    form.set("schedule_id", value.schedule);
    form.set("code", value.code.trim());
    start(async () => setError((await attendanceAction({}, form)).error ?? ""));
  };
  const cell = "block px-2 py-1 md:table-cell md:py-2 md:align-middle";
  return (
    <Fragment>
      <tr className={`grid grid-cols-[auto_1fr_auto] gap-x-1 border-t border-sand-100 py-2 md:table-row md:py-0 ${checked ? "bg-brand-50" : ""}`}>
        <td className={`${cell} row-span-4 pt-2`}><input type="checkbox" className="size-4" checked={checked} onChange={(ev) => onCheck(ev.target.checked)} aria-label={`${e.select}: ${row.name}`} /></td>
        <td className={`${cell} col-span-2`}>
          <p className="font-semibold"><bdi>{row.name}</bdi></p>
          {(row.job || row.department) && <p className="text-xs text-ink-500"><bdi>{[row.job, row.department].filter(Boolean).join(" · ")}</bdi></p>}
        </td>
        <td className={`${cell} col-span-2`}>
          <select value={value.schedule} onChange={(ev) => setValue({ ...value, schedule: ev.target.value })} aria-label={`${e.schedule}: ${row.name}`} className={field}>
            <option value="">{e.defaultSchedule}</option>
            {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </td>
        <td className={`${cell} col-start-2`}>
          <input data-code value={value.code} dir="ltr" maxLength={64} placeholder="—" aria-label={`${e.badge}: ${row.name}`}
            className={`${field} md:!w-32`} onChange={(ev) => setValue({ ...value, code: ev.target.value })}
            onKeyDown={(ev) => {
              if (ev.key !== "Enter") return;
              ev.preventDefault();
              save();
              const all = [...document.querySelectorAll<HTMLInputElement>("input[data-code]")];
              all[all.indexOf(ev.currentTarget) + 1]?.focus();
            }} />
        </td>
        {mobile && (
          <td className={`${cell} col-start-2`}>
            <Badge tone={row.phone_registered ? "success" : row.mobile ? "brand" : "neutral"}>
              {row.phone_registered ? e.phoneRegistered : row.mobile ? e.phoneOpen : e.phoneOff}
            </Badge>
          </td>
        )}
        <td className={`${cell} col-start-3 text-end`}>
          <span className="inline-flex items-center gap-2">
            {dirty && <Button type="button" className={small} disabled={pending} onClick={save}>{pending ? t.working : t.save}</Button>}
            <button type="button" aria-expanded={open} aria-label={`${e.more}: ${row.name}`} onClick={() => setOpen(!open)}
              className="rounded-lg px-3 py-1 text-lg leading-none ring-1 ring-sand-200 hover:bg-sand-100">⋯</button>
          </span>
        </td>
      </tr>
      {(open || error) && (
        <tr className="block md:table-row">
          <td colSpan={mobile ? 6 : 5} className="block bg-sand-50 px-3 py-3 md:table-cell">
            {error && <p role="alert" className="mb-2 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
            {open && (
              <div className="flex flex-wrap items-start gap-2">
                <Link href={`/${locale}/attendance/employee/${row.id}`} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">{e.record}</Link>
                {mobile && <InviteForm t={t} share={share} locale={locale} employeeId={row.id} name={row.name} label={row.mobile ? e.link : e.openPhone} />}
                {mobile && row.phone_registered && <ActionForm t={t} locale={locale} op="resetPhone" hidden={{ employee_id: row.id }} label={e.resetPhone} variant="ghost" confirm={e.resetConfirm} />}
                {mobile && row.mobile && <ActionForm t={t} locale={locale} op="disableMobile" hidden={{ employee_id: row.id }} label={e.closePhone} variant="ghost" confirm={e.closeConfirm} />}
              </div>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
}

/** The links made for a group, to send one by one or keep as a file, and who could not be invited. */
function InviteResults({ t, share, invited, skipped }: { t: Props["t"]; share: Props["share"]; invited: Invited[]; skipped: Skipped[] }) {
  const e = t.employees;
  const csv = () => download("invitations.csv", sheetCsv([
    [t.employee, e.login, e.phone, share.link],
    ...invited.map((i) => [i.name, i.login, i.phone, i.url]),
  ]), "text/csv;charset=utf-8");
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-sand-100 p-4 text-sm">
      <p role="status" className="font-semibold text-success-700">{e.invited.replace("{n}", String(invited.length))}</p>
      {invited.length > 0 && (
        <>
          <p className="text-ink-500">{e.invitedHelp}</p>
          <Button type="button" variant="secondary" className="self-start" onClick={csv}>{e.downloadLinks}</Button>
          <ul className="max-h-72 divide-y divide-sand-200 overflow-y-auto rounded-xl bg-white px-3">
            {invited.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><bdi className="font-semibold">{i.name}</bdi> <bdi dir="ltr" className="text-ink-500">{i.login}</bdi></span>
                <a target="_blank" rel="noopener noreferrer" className="rounded-xl bg-[#1f8f4e] px-3 py-1 text-xs font-semibold text-white"
                  href={`https://wa.me/${waNumber(i.phone)}?text=${encodeURIComponent(share.message.replace("{name}", i.name).replace("{link}", i.url))}`}>{share.whatsapp}</a>
              </li>
            ))}
          </ul>
        </>
      )}
      {skipped.length > 0 && (
        <div>
          <p className="font-semibold text-warning-700">{e.skipped.replace("{n}", String(skipped.length))}</p>
          <ul className="max-h-48 overflow-y-auto">
            {skipped.map((s) => <li key={s.id}><bdi className="font-semibold">{s.name}</bdi>: {s.reason}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

export function EmployeesTable({ t, share, locale, rows, total, filters, schedules, departments, mobile }: Props) {
  const e = t.employees;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const [schedule, setSchedule] = useState("");
  const [department, setDepartment] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [note, setNote] = useState<{ error?: string; done?: string }>({});
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [results, setResults] = useState<{ invited: Invited[]; skipped: Skipped[] } | null>(null);

  const onPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (ids: number[], on: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setSelected(next);
  };
  const apply = (call: () => Promise<{ data?: number; error?: string }>) => {
    setResults(null);
    start(async () => {
      const res = await call();
      setNote(res.error !== undefined ? { error: res.error } : { done: e.applied.replace("{n}", String(res.data)) });
    });
  };
  const invite = () => {
    const all = [...selected];
    if (!window.confirm(e.inviteAllConfirm.replace("{n}", String(all.length)))) return;
    setNote({});
    start(async () => {
      const out: { invited: Invited[]; skipped: Skipped[] } = { invited: [], skipped: [] };
      for (let at = 0; at < all.length; at += INVITE_BATCH) {
        setProgress({ done: at, all: all.length });
        const res = await bulkInvite(locale, all.slice(at, at + INVITE_BATCH), at + INVITE_BATCH >= all.length);
        if (res.error !== undefined) { setNote({ error: res.error }); break; }
        out.invited.push(...res.data.invited);
        out.skipped.push(...res.data.skipped);
      }
      setProgress(null);
      setResults(out);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-col gap-2 rounded-xl bg-white p-3 text-sm shadow-md ring-2 ring-brand-500">
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-semibold">{e.selected.replace("{n}", String(selected.size))}</p>
            {selected.size < total && (
              <button type="button" className="font-semibold text-brand-700 underline" disabled={pending} onClick={() => start(async () => {
                const res = await selectAll(locale, filters);
                if (res.error !== undefined) setNote({ error: res.error });
                else setSelected(new Set(res.data));
              })}>{e.selectAll.replace("{n}", String(total))}</button>
            )}
            <button type="button" className="text-ink-500 underline" onClick={() => setSelected(new Set())}>{e.clearSelection}</button>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex items-center gap-2">
              <select value={schedule} onChange={(ev) => setSchedule(ev.target.value)} aria-label={e.schedule} className={`${field} !w-auto`}>
                <option value="">{e.defaultSchedule}</option>
                {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <Button type="button" variant="secondary" className={small} disabled={pending} onClick={() => apply(() => bulkSchedule(locale, [...selected], Number(schedule)))}>{e.setSchedule}</Button>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <select value={department} onChange={(ev) => setDepartment(ev.target.value)} aria-label={e.department} className={`${field} !w-auto`}>
                <option value="">{e.newDepartment}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {!department && <input value={newDepartment} onChange={(ev) => setNewDepartment(ev.target.value)} maxLength={100} placeholder={e.departmentName} aria-label={e.departmentName} className={`${field} !w-44`} />}
              <Button type="button" variant="secondary" className={small} disabled={pending || (!department && !newDepartment.trim())}
                onClick={() => apply(() => bulkDepartment(locale, [...selected], Number(department), department ? "" : newDepartment))}>{e.setDepartment}</Button>
            </span>
            {mobile && (
              <span className="flex flex-wrap items-center gap-2">
                <Button type="button" className={small} disabled={pending} onClick={invite}>{e.openPhone}</Button>
                <Button type="button" variant="ghost" className={small} disabled={pending} onClick={() => {
                  if (window.confirm(e.closeAllConfirm.replace("{n}", String(selected.size)))) apply(() => bulkDisable(locale, [...selected]));
                }}>{e.closePhone}</Button>
              </span>
            )}
          </div>
        </div>
      )}
      {progress && (
        <div role="status" className="text-sm">
          <progress value={progress.done} max={progress.all} className="w-full" />
          <p>{e.progress.replace("{done}", String(progress.done)).replace("{n}", String(progress.all))}</p>
        </div>
      )}
      {note.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{note.error}</p>}
      {note.done && !pending && <p role="status" className="text-sm text-success-700">✓ {note.done}</p>}
      {results && <InviteResults t={t} share={share} {...results} />}
      {rows.length === 0 ? <p className="py-10 text-center text-sm text-ink-500">{e.noMatch}</p> : (
        <table className="block w-full text-sm md:table">
          <thead className="block text-ink-500 md:table-header-group">
            <tr className="flex items-center md:table-row">
              <th className="px-2 py-2 text-start">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" className="size-4" checked={onPage} onChange={(ev) => toggle(rows.map((r) => r.id), ev.target.checked)} aria-label={e.selectPage} />
                  <span className="md:hidden">{e.selectPage}</span>
                </label>
              </th>
              {[t.employee, e.schedule, e.badge, ...(mobile ? [e.phoneColumn] : []), ""].map((h, i) => (
                <th key={i} className="hidden px-2 py-2 text-start font-medium md:table-cell">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {rows.map((r) => (
              // A new key after a save shows what the server kept.
              <Row key={`${r.id}:${r.schedule_id}:${r.codes[0] ?? ""}`} t={t} share={share} locale={locale} row={r} schedules={schedules}
                mobile={mobile} checked={selected.has(r.id)} onCheck={(on) => toggle([r.id], on)} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
