"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { waNumber } from "@/components/invite-share";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/config";
import { logWhatsappReminder } from "../actions";

/** Opens WhatsApp on the number of the person billed, or else the guardian's, with the reminder written; the office sends it from there. */
export function WhatsappRemind({ t, locale, family, phone, text }: {
  t: Dictionary["school"]["remind"]; locale: Locale; family: number; phone: string; text: string;
}) {
  const [failed, setFailed] = useState(false);
  const [, start] = useTransition();
  const number = waNumber(phone);
  const box = useRef<HTMLDivElement>(null);
  // The page streams in after the browser has looked for "#remind" (the dashboard's Remind button): go there now.
  useEffect(() => {
    if (window.location.hash === "#remind") box.current?.closest("#remind")?.scrollIntoView();
  }, []);
  return (
    <div ref={box} className="mt-3 flex flex-col gap-2 border-t border-sand-100 pt-3">
      <a href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"
        onClick={() => start(async () => setFailed(!(await logWhatsappReminder(locale, family))))}
        className="rounded-xl bg-[#1f8f4e] px-4 py-2 text-center text-sm font-semibold text-white hover:opacity-90">
        {t.whatsapp}
      </a>
      <p className="text-xs text-ink-500">{number ? t.whatsappHelp : t.whatsappNoNumber}</p>
      {failed && <p className="text-xs text-danger-700">{t.notLogged}</p>}
      <details>
        <summary className="cursor-pointer text-xs font-semibold text-brand-700">{t.preview}</summary>
        <p dir="auto" className="mt-1.5 whitespace-pre-line rounded-lg bg-sand-50 px-2.5 py-2 text-xs">{text}</p>
      </details>
    </div>
  );
}
