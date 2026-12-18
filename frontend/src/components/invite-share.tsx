"use client";

import { useState, type ReactNode } from "react";
import { inputClass } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

type S = Dictionary["share"];
export type InviteInfo = { expires: string; sent_at: string | null } | null | undefined;

/** "2026-12-24T10:00:00Z" as the date and time in Morocco. */
export function inviteDate(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, {
    dateStyle: "medium", timeStyle: "short", numberingSystem: "latn", timeZone: "Africa/Casablanca",
  }).format(new Date(iso));
}

/** A Moroccan mobile number for wa.me (0612345678 or +212 6 12 34 56 78 -> 212612345678); "" when not one. */
export function waNumber(phone?: string | null) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (/^0[5-7]\d{8}$/.test(digits)) return `212${digits.slice(1)}`;
  if (/^212[5-7]\d{8}$/.test(digits)) return digits;
  if (/^00212[5-7]\d{8}$/.test(digits)) return digits.slice(2);
  return "";
}

/** An invitation link to pass on: copy it, or send it by WhatsApp (to the person's mobile when known), with how
 * long it works. */
export function InviteShare({ t, locale, url, phone, invite, name }: {
  t: S; locale: Locale; url: string; phone?: string | null; invite?: InviteInfo; name?: string;
}) {
  const [copied, setCopied] = useState(false);
  const until = invite?.expires ? inviteDate(invite.expires, locale) : "";
  const text = (until ? t.messageUntil.replace("{date}", until) : t.message).replace("{name}", name ?? "").replace("{link}", url);
  const wa = `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text.trim())}`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input readOnly value={url} dir="ltr" aria-label={t.link} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} text-xs`} />
        <button type="button" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false))}
          className="shrink-0 rounded-xl bg-white px-3 text-xs font-semibold text-ink-900 ring-1 ring-sand-200 hover:bg-sand-100">
          {copied ? t.copied : t.copy}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <a href={wa} target="_blank" rel="noopener noreferrer"
          className="rounded-xl bg-[#1f8f4e] px-3 py-1.5 font-semibold text-white hover:opacity-90">{t.whatsapp}</a>
        {until && <span className="text-ink-700">{t.validUntil.replace("{date}", until)}</span>}
      </div>
    </div>
  );
}

/** "Link valid until ..." for an invitation still waiting, with a way to cancel that link (passed as a form). */
export function InviteValidity({ t, locale, invite, children }: { t: S; locale: Locale; invite: InviteInfo; children?: ReactNode }) {
  if (!invite?.expires) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
      <span>{t.validUntil.replace("{date}", inviteDate(invite.expires, locale))}</span>
      {children}
    </div>
  );
}
