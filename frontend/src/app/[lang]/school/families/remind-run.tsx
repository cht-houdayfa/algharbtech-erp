"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { RemindRun } from "@/lib/school";

const EVERY = 10_000; // ms between two looks at the progress

/** How far "remind every family" is (Odoo works through it in the background), then what became of it. */
export function RemindRunNote({ t, run }: { t: Dictionary["school"]; run: RemindRun }) {
  const router = useRouter();
  const running = run.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, EVERY);
    return () => clearInterval(timer);
  }, [router, running]);
  const r = t.remind;
  const names = (list: string[]) => <bdi>{list.join(", ")}</bdi>;
  return (
    <div role="status" className={`mb-6 rounded-xl px-4 py-3 text-sm ${running ? "bg-brand-50 text-brand-700" : "bg-success-100 text-success-700"}`}>
      {running ? (
        <>
          <p>{r.running.replace("{n}", String(run.total - run.left)).replace("{total}", String(run.total))}</p>
          <div role="progressbar" aria-label={r.title} aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.total - run.left}
            className="mt-2 h-2 overflow-hidden rounded-full bg-brand-100">
            <div className="h-full rounded-full bg-brand-700 transition-[width]" style={{ width: `${((run.total - run.left) / Math.max(run.total, 1)) * 100}%` }} />
          </div>
        </>
      ) : (
        <p>
          {r.sent.replace("{n}", String(run.sent))}
          {run.skipped > 0 && <> {r.skipped.replace("{n}", String(run.skipped))}</>}
          {run.recent > 0 && <> {r.recent.replace("{n}", String(run.recent))}</>}
        </p>
      )}
      {run.no_email.length > 0 && <p className="mt-1 text-warning-700">{r.noEmail} {names(run.no_email)}</p>}
      {run.failed.length > 0 && <p className="mt-1 text-danger-700">{r.failed} {names(run.failed)}</p>}
    </div>
  );
}
