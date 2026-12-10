"use client";

import { useRef, useState, useTransition } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CardForm } from "@/lib/parent";
import { payInvoice } from "./actions";

/** Asks for a signed order, then posts it to CMI's hosted card page (the browser leaves our site). */
export function CardButton({ t, invoiceId, lang, label }: { t: Dictionary["parent"]; invoiceId: number; lang: string; label: string }) {
  const [form, setForm] = useState<CardForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  function pay() {
    setError(null);
    start(async () => {
      const result = await payInvoice(invoiceId, lang);
      if ("error" in result) {
        setError(result.error === "generic" || result.error === "session" ? t.cardError : result.error);
        return;
      }
      setForm(result);
      requestAnimationFrame(() => ref.current?.submit());
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={pay} disabled={pending || Boolean(form)}
        className="whitespace-nowrap rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
        {pending || form ? t.cardStarting : label}
      </button>
      {error && <p role="alert" className="max-w-56 text-xs text-danger-700">{error}</p>}
      {form && (
        <form ref={ref} method="post" action={form.url} acceptCharset="UTF-8" className="hidden">
          {Object.entries(form.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        </form>
      )}
    </div>
  );
}
