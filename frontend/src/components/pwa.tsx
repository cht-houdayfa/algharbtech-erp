"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useOffline } from "next/offline";
import { dropPushSubscription } from "./push-button";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Registers the service worker (installable app, offline page, notifications) and says when the network is gone. */
export function PwaSetup({ offline }: { offline: string }) {
  const isOffline = useOffline();
  useEffect(() => {
    const keep = (e: Event) => {
      e.preventDefault(); // shown by our own button instead of the browser's banner
      deferred = e as InstallEvent;
      notify();
    };
    const done = () => {
      deferred = null;
      notify();
    };
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", done);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  if (!isOffline) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 bg-warning-700 px-4 py-2 text-center text-sm font-semibold text-white">
      {offline}
    </div>
  );
}

const standalone = () => window.matchMedia("(display-mode: standalone)").matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** "Install the app": the browser's own prompt on Android and computers, the steps on iPhone; hidden once installed.
 * compact: only the icon on a phone. */
export function InstallButton({ t, compact = false, className = "" }: { t: { install: string; iosTitle: string; iosSteps: string; close: string }; compact?: boolean; className?: string }) {
  const canPrompt = useSyncExternalStore(subscribe, () => deferred !== null, () => false);
  const mode = useSyncExternalStore(() => () => undefined, () => (standalone() ? "installed" : ios() ? "ios" : "other"), () => "installed");
  const [help, setHelp] = useState(false);
  if (mode === "installed" || (mode === "other" && !canPrompt)) return null;
  async function install() {
    if (mode === "ios") {
      setHelp(true);
      return;
    }
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    notify();
  }
  return (
    <>
      <button type="button" onClick={install} className={`whitespace-nowrap rounded-lg ${compact ? "px-1.5 sm:px-3" : "px-3"} py-1.5 text-sm font-semibold ${className}`}>
        📲 <span className={compact ? "sr-only sm:not-sr-only" : ""}>{t.install}</span>
      </button>
      {help && (
        <div role="dialog" aria-modal="true" aria-label={t.iosTitle} className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-4 sm:place-items-center" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-card bg-white p-5 text-ink-900 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold">{t.iosTitle}</p>
            <ol className="mt-2 list-decimal ps-5 text-sm text-ink-700">
              {t.iosSteps.split("|").map((s) => <li key={s} className="mt-1">{s}</li>)}
            </ol>
            <button type="button" onClick={() => setHelp(false)} className="mt-4 w-full rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white">{t.close}</button>
          </div>
        </div>
      )}
    </>
  );
}

/** After signing out: what the browser kept for this user goes (saved positions, drafts, the service worker's caches
 * other than the app's own static files). */
export function SignedOutCleanup() {
  useEffect(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch { /* storage off */ }
    navigator.serviceWorker?.controller?.postMessage("signed-out");
    dropPushSubscription().catch(() => undefined);
  }, []);
  return null;
}
