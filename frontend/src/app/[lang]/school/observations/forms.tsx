"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ObsCategory } from "@/lib/school";
import { saveObsCategory, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** One kind of observation as the director sets it (or a new one): name, icon, kind, what the family is told. */
export function ObsCategoryForm({ t, locale, category }: { t: Dictionary["school"]; locale: Locale; category?: ObsCategory }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveObsCategory, {});
  const v = state.values ?? {};
  const k = t.observations;
  const c = category;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="lang" value={locale} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-500">{k.icon}</span>
        <input name="icon" defaultValue={v.icon ?? c?.icon ?? ""} maxLength={4} className={`${inputClass} w-16 text-center`} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-500">{k.name}</span>
        <input name="name" defaultValue={v.name ?? c?.custom_name ?? ""} placeholder={c?.name} maxLength={40} required={!c} className={`${inputClass} w-48`} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-500">{k.polarity}</span>
        <select key={`p${v.polarity ?? ""}`} name="polarity" defaultValue={v.polarity ?? c?.polarity ?? "positive"} className={`${inputClass} w-36`}>
          {(["positive", "negative", "neutral"] as const).map((p) => <option key={p} value={p}>{k.polarities[p]}</option>)}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-500">{k.notify}</span>
        <select key={`n${v.notify ?? ""}`} name="notify" defaultValue={v.notify ?? c?.notify ?? "digest"} className={`${inputClass} w-52`}>
          {(["digest", "threshold", "never"] as const).map((n) => <option key={n} value={n}>{k.notifies[n]}</option>)}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-500">{k.threshold}</span>
        <span className="flex items-center gap-1 text-xs">
          <input name="threshold_count" type="number" min={1} max={20} defaultValue={v.threshold_count ?? c?.threshold_count ?? 3} className={`${inputClass} w-16`} />
          {k.timesIn}
          <input name="threshold_days" type="number" min={1} max={90} defaultValue={v.threshold_days ?? c?.threshold_days ?? 14} className={`${inputClass} w-16`} />
          {k.days}
        </span>
      </label>
      {c && (
        <label className="flex items-center gap-1.5 pb-2.5 text-sm">
          <input type="checkbox" name="active" value="1" defaultChecked={v.active !== undefined ? v.active === "1" : c.active} className="size-4 accent-brand-600" />
          {k.active}
        </label>
      )}
      <Button variant="secondary" disabled={pending}>{pending ? t.form.working : c ? t.setup.save : k.add}</Button>
      <div className="basis-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}
