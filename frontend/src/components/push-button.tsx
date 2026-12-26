"use client";

import { useEffect, useState } from "react";
import { pushKey, pushSubscribe, pushTest, pushUnsubscribe } from "@/app/push-actions";

type T = { enable: string; enabled: string; blocked: string; failed: string; turnOff: string };
type State = "hidden" | "off" | "on" | "blocked" | "busy";

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** A refusal written by the server (shown as is); the browser's own errors get the generic message. */
class ServerRefusal extends Error {}

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

/** "Turn on notifications" for this device: asks the browser, subscribes it and sends a test; pressed again, turns
 * them off. compact: only the bell on a phone. Hidden where the browser cannot receive them (an iPhone shows it once the app is installed). */
export function PushButton({ t, lang, compact = false, className = "" }: { t: T; lang: string; compact?: boolean; className?: string }) {
  const [state, setState] = useState<State>("hidden");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      if (!supported()) return;
      const reg = await registration();
      if (!reg) return; // the app's service worker is not there (development)
      if (Notification.permission === "denied") return live && setState("blocked");
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        // Keeps the server in step (a renewed address, or the browser now used by this account).
        await pushSubscribe(lang, sub.toJSON());
        if (live) setState("on");
      } else if (live) setState("off");
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [lang]);

  async function turnOn() {
    setState("busy");
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "blocked" : "off");
      const key = await pushKey(lang);
      const reg = await registration();
      if (!key || !reg) throw new Error();
      let sub = await reg.pushManager.getSubscription();
      const previous = sub?.endpoint;
      if (sub) await sub.unsubscribe(); // made with another key, or stale
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const res = await pushSubscribe(lang, sub.toJSON(), previous);
      if (!res.ok) {
        await sub.unsubscribe();
        throw res.error ? new ServerRefusal(res.error) : new Error();
      }
      setState("on");
      await pushTest(lang);
    } catch (e) {
      setError(e instanceof ServerRefusal ? e.message : t.failed);
      setState("off");
    }
  }

  async function turnOff() {
    setState("busy");
    const sub = await (await registration())?.pushManager.getSubscription();
    if (sub) {
      await pushUnsubscribe(lang, sub.endpoint);
      await sub.unsubscribe().catch(() => undefined);
    }
    setState("off");
  }

  if (state === "hidden") return null;
  if (state === "blocked") {
    return <span title={t.blocked} className={`whitespace-nowrap rounded-lg ${compact ? "px-1.5 sm:px-3" : "px-3"} py-1.5 text-sm text-ink-500 ${className}`}>🔕</span>;
  }
  const on = state === "on";
  return (
    <span className="relative inline-flex">
      <button type="button" disabled={state === "busy"} aria-pressed={on} title={on ? t.turnOff : t.enable}
        onClick={on ? turnOff : turnOn}
        className={`whitespace-nowrap rounded-lg ${compact ? "px-1.5 sm:px-3" : "px-3"} py-1.5 text-sm font-semibold disabled:opacity-60 ${className}`}>
        {on ? "🔔" : "🔕"} <span className={on || compact ? "sr-only sm:not-sr-only" : ""}>{on ? t.enabled : t.enable}</span>
      </button>
      {error && <span role="alert" className="absolute end-0 top-full z-50 mt-1 w-56 rounded-lg bg-danger-100 p-2 text-xs text-danger-700 shadow">{error}</span>}
    </span>
  );
}

/** Signed out: this browser stops getting the account's notifications (the push service then forgets it). */
export async function dropPushSubscription() {
  if (!supported()) return;
  const sub = await (await registration())?.pushManager.getSubscription();
  await sub?.unsubscribe().catch(() => undefined);
}
