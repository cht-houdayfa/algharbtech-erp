import { Badge, type Tone } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { StockStatus } from "@/lib/stock-query";

const tone: Record<StockStatus, Tone> = { ok: "success", low: "warning", out: "danger" };

export function StockBadge({ status, t }: { status: StockStatus; t: Dictionary["stock"] }) {
  return <Badge tone={tone[status]}>{t.status[status]}</Badge>;
}
