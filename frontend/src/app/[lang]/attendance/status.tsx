import { Badge, type Tone } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Status } from "@/lib/attendance";

const TONES: Record<Status, Tone> = { present: "success", incomplete: "warning", absent: "danger", off: "neutral", holiday: "brand", leave: "brand", expected: "neutral" };

export function StatusBadge({ t, status }: { t: Dictionary["attendance"]; status: Status }) {
  return <Badge tone={TONES[status]}>{t.status[status]}</Badge>;
}
