"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { archiveBom, type MrpFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

export function ArchiveForm({ t, locale, id, active }: { t: Dictionary["mrp"]; locale: Locale; id: number; active: boolean }) {
  const [state, action, pending] = useActionState<MrpFormState, FormData>(archiveBom, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "" : "1"} />
      <ErrorNote t={t} error={state.error} />
      <button disabled={pending} className={`text-sm font-semibold hover:underline disabled:opacity-50 ${active ? "text-danger-700" : "text-brand-700"}`}>{active ? t.archive : t.restore}</button>
    </form>
  );
}
