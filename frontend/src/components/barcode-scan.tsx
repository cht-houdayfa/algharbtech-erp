"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { inputClass } from "./ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { onceShown } from "@/lib/barcode";
import { barcodeReader } from "@/lib/barcode-reader";

type T = Dictionary["scan"];
/** What to tell the person about a code just read. */
export type ScanResult = { ok: boolean; message: string };

/**
 * A button that opens the phone's camera to read barcodes. It closes after the first code, or with `keepOpen`
 * stays open to read one article after the other and shows what `onCode` answers.
 */
export function BarcodeScan({ t, onCode, keepOpen = false }: { t: T; onCode: (code: string) => ScanResult | void | Promise<ScanResult | void>; keepOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  // Phones without a reader of their own download ours (1 MB, once): once the page is shown, before it is needed.
  useEffect(() => {
    const timer = setTimeout(() => void barcodeReader().catch(() => {}), 1000);
    return () => clearTimeout(timer);
  }, []);
  const start = () => {
    // Phones only allow sound that a tap has started.
    try { audio.current ??= new AudioContext(); void audio.current.resume(); } catch { /* no sound then */ }
    setOpen(true);
  };
  const read = async (code: string) => {
    const result = await onCode(code);
    signal(audio.current, !result || result.ok);
    if (!keepOpen) setOpen(false);
    return result;
  };
  return (
    <>
      <button type="button" onClick={start} aria-label={t.open} title={t.open}
        className="grid w-12 shrink-0 place-items-center rounded-xl bg-white text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">
        <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 8v8M10.5 8v8M13.5 8v8M17 8v8" />
        </svg>
      </button>
      {open && createPortal(<Scanner t={t} keepOpen={keepOpen} onRead={read} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Scanner({ t, keepOpen, onRead, onClose }: { t: T; keepOpen: boolean; onRead: (code: string) => Promise<ScanResult | void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<"denied" | "none" | "failed" | null>(null);
  const [ready, setReady] = useState(false);
  const [reading, setReading] = useState(false);
  const [last, setLast] = useState<ScanResult | null>(null);
  const handle = useEffectEvent(async (code: string) => {
    const result = await onRead(code);
    if (result) setLast(result);
  });

  useEffect(() => {
    dialog.current?.showModal();
    let stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout> | undefined, stopped = false;
    const isNew = onceShown();
    (async () => {
      try {
        // Browsers hide the camera from pages that are not served over HTTPS.
        if (!navigator.mediaDevices?.getUserMedia) return setProblem("none");
        const preparing = barcodeReader();
        preparing.catch(() => {}); // reported below, once the camera is open
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped || !video.current) return release(stream);
        // The picture comes first: the reader may still be on its way the first time.
        video.current.srcObject = stream;
        await video.current.play();
        setReady(true);
        const read = await preparing;
        if (stopped) return;
        setReading(true);
        const look = async () => {
          if (stopped || !video.current) return;
          const code = await read(video.current).catch(() => null);
          if (stopped) return;
          if (isNew(code, performance.now()) && code) await handle(code);
          if (!stopped && (keepOpen || !code)) timer = setTimeout(look, 120);
        };
        void look();
      } catch (e) {
        if (stopped) return;
        if (stream) release(stream);
        const name = e instanceof Error ? e.name : "";
        setProblem(name === "NotAllowedError" ? "denied" : name === "NotFoundError" ? "none" : "failed");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); if (stream) release(stream); };
  }, [keepOpen]);

  return (
    <dialog ref={dialog} aria-label={t.title} onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none flex-col bg-ink-900 text-white open:flex sm:m-auto sm:h-auto sm:w-[34rem] sm:rounded-card">
      <div className="flex items-center justify-between gap-3 p-4">
        <h2 className="font-semibold">{t.title}</h2>
        <button type="button" onClick={onClose} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-ink-900">{t.close}</button>
      </div>
      <div className="relative min-h-0 flex-1 bg-black sm:aspect-[4/3] sm:flex-none">
        <video ref={video} muted playsInline className={`size-full object-cover ${problem ? "hidden" : ""}`} />
        {ready && !problem && <div aria-hidden className="absolute inset-x-8 top-1/2 h-32 -translate-y-1/2 rounded-2xl ring-4 ring-white/80" />}
        {(problem || !ready) && <p role={problem ? "alert" : "status"} className="absolute inset-0 grid place-items-center p-8 text-center text-sm">{problem ? t[problem] : t.starting}</p>}
      </div>
      <p role="status" className={`min-h-20 p-4 text-center text-sm ${last ? (last.ok ? "bg-success-700 font-semibold" : "bg-danger-700 font-semibold") : ""}`}>{last?.message ?? (ready && !reading && !problem ? t.preparing : t.hint)}</p>
    </dialog>
  );
}

function release(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

/** A short beep and buzz, so the person can keep their eyes on the articles; lower when the code is unknown. */
function signal(audio: AudioContext | null, ok: boolean) {
  navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
  if (!audio || audio.state !== "running") return;
  const tone = audio.createOscillator(), volume = audio.createGain();
  tone.frequency.value = ok ? 1200 : 300;
  volume.gain.value = 0.15;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + (ok ? 0.1 : 0.3));
}

/** A barcode field of a form, typed, scanned with a reader, or read by the camera; `onCode` hears each new code. */
export function BarcodeInput({ t, name, defaultValue = "", onCode }: { t: T; name: string; defaultValue?: string; onCode?: (code: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const told = useRef(defaultValue);
  const tell = () => {
    const code = input.current?.value.trim() ?? "";
    if (code !== told.current) onCode?.(code);
    told.current = code;
  };
  return (
    <span className="flex gap-2">
      {/* A reader ends with Enter: it must not send the form before the rest is filled in. */}
      <input ref={input} name={name} maxLength={64} dir="ltr" inputMode="numeric" defaultValue={defaultValue} className={inputClass}
        onBlur={tell} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); tell(); } }} />
      <BarcodeScan t={t} onCode={(code) => { if (input.current) input.current.value = code; tell(); }} />
    </span>
  );
}
