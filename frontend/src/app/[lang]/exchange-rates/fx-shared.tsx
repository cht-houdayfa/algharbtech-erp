import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { RateSource } from "@/lib/currency";

export function SourceBadge({ t, source }: { t: Dictionary["fx"]; source: RateSource }) {
  if (!source) return <span className="text-ink-500">—</span>;
  return <Badge tone={source === "bam" ? "success" : source === "manual" ? "brand" : "neutral"}>{t.sources[source]}</Badge>;
}

export function Change({ value }: { value: number | null }) {
  if (value === null || value === undefined) return <span className="text-ink-500">—</span>;
  const tone = value > 0 ? "text-danger-700" : value < 0 ? "text-success-700" : "text-ink-500";
  return <span dir="ltr" className={`tabular-nums ${tone}`}>{value > 0 ? "+" : ""}{value.toFixed(2)}%</span>;
}
