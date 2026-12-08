"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CardForm } from "@/lib/saas";
import { payByCard } from "./actions";

type T = Dictionary["saas"]["pay"];

/** Asks for a signed order, then posts it to CMI's hosted page (the browser leaves our site). */
export function CardButton({ t, id, token, lang, label }: { t: T; id: number; token: string; lang: string; label: string }) {
  const [form, setForm] = useState<CardForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  function pay() {
    setError(null);
    start(async () => {
      const result = await payByCard(id, token, lang);
      if ("error" in result) {
        setError(t.errors[result.error as keyof T["errors"]] ?? t.errors.unavailable);
        return;
      }
      setForm(result);
      requestAnimationFrame(() => ref.current?.submit());
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <Button type="button" onClick={pay} disabled={pending || Boolean(form)}>
        {pending || form ? t.cardStarting : label}
      </Button>
      {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
      {form && (
        <form ref={ref} method="post" action={form.url} acceptCharset="UTF-8" className="hidden">
          {Object.entries(form.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        </form>
      )}
    </div>
  );
}
