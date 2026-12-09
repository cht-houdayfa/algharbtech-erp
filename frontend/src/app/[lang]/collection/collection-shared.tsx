import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";

export function LevelBadge({ t, level }: { t: Dictionary["collection"]; level: number }) {
  if (!level) return <span className="text-ink-500">—</span>;
  return <Badge tone={level === 3 ? "danger" : level === 2 ? "warning" : "brand"}>{t.levels[String(level) as "1" | "2" | "3"]}</Badge>;
}

export function DaysBadge({ t, days }: { t: Dictionary["collection"]; days: number }) {
  if (days <= 0) return <Badge tone="success">{t.notDue}</Badge>;
  return (
    <span className="whitespace-nowrap">
      <Badge tone={days > 60 ? "danger" : days > 30 ? "warning" : "neutral"}>{t.daysLate.replace("{n}", String(days))}</Badge>
    </span>
  );
}
