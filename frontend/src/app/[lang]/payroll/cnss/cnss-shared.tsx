import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CnssRow } from "@/lib/declarations";

export function CnssState({ t, row }: { t: Dictionary["declarations"]; row: Pick<CnssRow, "state" | "warning_count"> }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge tone={row.state === "generated" ? "success" : row.state === "loaded" ? "brand" : "neutral"}>{t.cnss.states[row.state]}</Badge>
      {row.warning_count > 0 && <Badge tone="warning">{t.warnings.replace("{n}", String(row.warning_count))}</Badge>}
    </span>
  );
}
