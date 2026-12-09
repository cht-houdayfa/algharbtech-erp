import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { IsRow } from "@/lib/corporate-tax";

export function IsStateBadge({ t, state }: { t: Dictionary["corporateTax"]; state: IsRow["state"] }) {
  return <Badge tone={state === "posted" ? "success" : state === "computed" ? "brand" : "neutral"}>{t.states[state]}</Badge>;
}
