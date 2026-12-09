import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OperationState } from "@/lib/operations";

export function OperationBadge({ t, state }: { t: Dictionary["operations"]; state: OperationState }) {
  const tone = state === "done" ? "success" : state === "cancel" ? "neutral" : state === "assigned" ? "brand" : "warning";
  return <Badge tone={tone}>{t.states[state]}</Badge>;
}
