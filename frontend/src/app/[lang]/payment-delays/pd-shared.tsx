import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PdState } from "@/lib/payment-delays";

export function PdStateBadge({ t, state }: { t: Dictionary["paymentDelays"]; state: PdState }) {
  return <Badge tone={state === "filed" ? "success" : state === "computed" ? "brand" : "neutral"}>{t.states[state]}</Badge>;
}

/** "Q3 2026" in the reader's language. */
export const quarterLabel = (t: Dictionary["paymentDelays"], year: number, quarter: number) =>
  t.quarterLabel.replace("{quarter}", String(quarter)).replace("{year}", String(year));
