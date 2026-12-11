"use client";

import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { formatMoney } from "@/lib/format";

const BILLED = "#5b7fbf";
const COLLECTED = "#1f8a6a";

type Month = { month: string; label: string; billed: number; collected: number };

/** Fees billed and collected per month: grouped bars, a hover tooltip per month and a legend. */
export function FeesChart({ locale, currency, months, labels }: {
  locale: Locale; currency: string; months: Month[];
  labels: { billed: string; collected: string; rate: string; empty: string };
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...months.map((m) => m.billed));
  if (months.length === 0 || max <= 0) return <p className="text-sm text-ink-500">{labels.empty}</p>;
  const W = 640, H = 220, top = 12, bottom = 28, left = 8, right = 8;
  const plot = H - top - bottom;
  const step = (W - left - right) / months.length;
  const bar = Math.min(22, (step - 10) / 2);
  const y = (v: number) => top + plot - (v / max) * plot;
  const money = (n: number) => formatMoney(n, currency, locale);
  const grid = [0.25, 0.5, 0.75, 1].map((f) => top + plot - f * plot);
  const h = hover !== null ? months[hover] : null;
  // Arabic reads time from right to left: the first month sits on the right.
  const pos = (i: number) => (locale === "ar" ? months.length - 1 - i : i);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4 text-xs text-ink-700">
        {[[BILLED, labels.billed], [COLLECTED, labels.collected]].map(([c, l]) => (
          <span key={l} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c }} />{l}</span>
        ))}
      </div>
      <div className="relative" dir="ltr">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${labels.billed} / ${labels.collected}`}
          onMouseLeave={() => setHover(null)}>
          {grid.map((g) => <line key={g} x1={left} x2={W - right} y1={g} y2={g} stroke="#e8e0d2" strokeWidth={1} strokeDasharray="2 3" />)}
          <line x1={left} x2={W - right} y1={top + plot} y2={top + plot} stroke="#b9ad98" strokeWidth={1} />
          {months.map((m, i) => {
            const cx = left + step * pos(i) + step / 2;
            const bars: [number, string, number][] = [[m.billed, BILLED, cx - bar - 1], [m.collected, COLLECTED, cx + 1]];
            return (
              <g key={m.month} opacity={hover === null || hover === i ? 1 : 0.45}>
                <rect x={left + step * pos(i)} y={top} width={step} height={plot + bottom} fill="transparent"
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${m.label}: ${money(m.billed)} / ${money(m.collected)}`} />
                {bars.map(([v, c, x]) => v > 0 && (
                  <path key={c} pointerEvents="none" fill={c}
                    d={`M${x},${top + plot} V${y(v) + 4} Q${x},${y(v)} ${x + 4},${y(v)} H${x + bar - 4} Q${x + bar},${y(v)} ${x + bar},${y(v) + 4} V${top + plot} Z`} />
                ))}
                <text x={cx} y={H - 9} textAnchor="middle" fontSize={11} fill="#5b6472" pointerEvents="none">{m.label}</text>
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div dir={locale === "ar" ? "rtl" : "ltr"} className="pointer-events-none absolute top-0 z-10 rounded-lg bg-ink-900 px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: `${Math.min(80, Math.max(0, ((pos(hover) + 0.5) / months.length) * 100 - 10))}%` }}>
            <p className="mb-1 font-semibold">{h.label}</p>
            <p className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: BILLED }} />{labels.billed}: <bdi className="tabular-nums">{money(h.billed)}</bdi></p>
            <p className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: COLLECTED }} />{labels.collected}: <bdi className="tabular-nums">{money(h.collected)}</bdi></p>
            {h.billed > 0 && <p className="mt-1 text-white/80">{labels.rate}: {Math.round((h.collected / h.billed) * 100)} %</p>}
          </div>
        )}
      </div>
    </div>
  );
}
