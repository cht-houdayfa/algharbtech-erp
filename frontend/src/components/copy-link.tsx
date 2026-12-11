"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";

/** The family's link to this page, to keep: selectable, with a copy button. */
export function CopyLink({ url, label, copied }: { url: string; label: string; copied: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex gap-2">
      <input readOnly value={url} dir="ltr" aria-label={label} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} text-xs`} />
      <button type="button" className="shrink-0 rounded-xl bg-white px-3 text-xs font-semibold text-ink-900 ring-1 ring-sand-200 hover:bg-sand-100"
        onClick={() => navigator.clipboard?.writeText(url).then(() => setDone(true), () => setDone(false))}>
        {done ? copied : label}
      </button>
    </div>
  );
}
