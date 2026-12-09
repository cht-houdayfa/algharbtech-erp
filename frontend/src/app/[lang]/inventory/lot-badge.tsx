import { Badge, type Tone } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { LotStatus } from "@/lib/stock-query";

const tone: Record<LotStatus, Tone> = { ok: "success", expiring: "warning", expired: "danger", none: "neutral" };

/** Expiry state of a lot: expired, alert date reached, fine; nothing for lots without expiry. */
export function LotBadge({ status, t }: { status: LotStatus; t: Dictionary["stock"] }) {
  if (status === "none") return null;
  return <Badge tone={tone[status]}>{t.lots.status[status]}</Badge>;
}
