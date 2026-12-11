"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CrewPaired } from "@/lib/bus-types";

/** Pairs this browser with the bus and opens the crew page with the phone's own key (which the office can revoke). */
export function PairHere({ code, locale, t }: { code: string; locale: Locale; t: Dictionary["bus"] }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const [error, setError] = useState("");
  async function pair() {
    setState("busy");
    try {
      const res = await fetch("/api/bus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "pair", code, lang: locale, name: phoneName(t.pairBrowser), platform: "web" }),
      });
      const reply = (await res.json()) as { ok: boolean; result?: CrewPaired; message?: string };
      if (reply.ok && reply.result) {
        router.replace(`/${locale}/bus/${reply.result.key}`);
        return;
      }
      setError(reply.message ?? t.pairExpired);
    } catch {
      setError(t.unavailable);
    }
    setState("failed");
  }
  return (
    <div className="mt-4">
      <Button onClick={pair} disabled={state === "busy"} className="w-full">{state === "busy" ? t.pairWorking : t.pairUseHere}</Button>
      {state === "failed" && <p role="alert" className="mt-3 text-sm text-danger-700">{error}</p>}
    </div>
  );
}

/** A short name for the phone, from what the browser says of itself (e.g. "Android · Chrome"). */
function phoneName(fallback: string) {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "";
  const browser = /SamsungBrowser/.test(ua) ? "Samsung" : /Edg\//.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return [os, browser].filter(Boolean).join(" · ") || fallback;
}
