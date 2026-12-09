import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { AssetState } from "@/lib/assets";

export function AssetStateBadge({ t, state }: { t: Dictionary["assets"]; state: AssetState }) {
  return <Badge tone={state === "running" ? "brand" : state === "closed" ? "success" : "neutral"}>{t.states[state]}</Badge>;
}
