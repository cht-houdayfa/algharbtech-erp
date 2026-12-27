"use client";

import { useState, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { shrinkPhoto } from "@/lib/photo";

/** A product's picture, taken with the phone or chosen from its gallery (the phone asks which), made small before `onPhoto`. */
export function PhotoInput({ t, src, busy = false, onPhoto, children }: {
  t: Dictionary["stock"]["photo"]; src: string | null; busy?: boolean; onPhoto: (dataUrl: string) => void; children?: ReactNode;
}) {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setWorking(true);
    setFailed(false);
    try { onPhoto(await shrinkPhoto(file)); } catch { setFailed(true); }
    setWorking(false);
  };
  const wait = working || busy;
  return (
    <div className="flex items-center gap-4">
      <div className="grid size-28 shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-sand-200">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private picture, read as the signed-in user */}
        {src ? <img src={src} alt={t.title} className="size-28 object-contain" /> : <span className="px-2 text-center text-xs text-ink-500">{t.none}</span>}
      </div>
      <div className="flex flex-col items-start gap-2 text-sm">
        <label className={`cursor-pointer rounded-xl bg-white px-4 py-2.5 font-semibold ring-1 ring-sand-200 focus-within:ring-2 focus-within:ring-brand-500 hover:bg-sand-100 ${wait ? "pointer-events-none opacity-50" : ""}`}>
          {wait ? t.working : src ? t.change : t.add}
          <input type="file" accept="image/*" className="sr-only" disabled={wait} aria-label={src ? t.change : t.add}
            onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {children}
        {failed && <p role="alert" className="text-danger-700">{t.failed}</p>}
      </div>
    </div>
  );
}
