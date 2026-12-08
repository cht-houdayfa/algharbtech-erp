"use client";

import { useSearchParams } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries";

type T = Dictionary["declarations"];

export function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ texts }: { texts: Record<string, string> }) {
  const done = useSearchParams().get("done");
  if (!done || !texts[done]) return null;
  return <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{texts[done]}</p>;
}
