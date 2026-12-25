import { Badge, type Tone } from "./ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { InvoiceStatus } from "@/lib/invoice-query";

const tone: Record<InvoiceStatus, Tone> = { paid: "success", sent: "brand", draft: "neutral", overdue: "danger", corrected: "neutral", credit: "warning" };

export function InvoiceBadge({ status, dict }: { status: InvoiceStatus; dict: Dictionary }) {
  return <Badge tone={tone[status]}>{dict.dashboard.statuses[status]}</Badge>;
}
