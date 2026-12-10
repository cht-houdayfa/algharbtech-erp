import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { productionTone } from "@/lib/mrp-query";

export function ProductionBadge({ t, status }: { t: Dictionary["mrp"]; status: string }) {
  return <Badge tone={productionTone(status)}>{(t.states as Record<string, string>)[status] ?? status}</Badge>;
}
