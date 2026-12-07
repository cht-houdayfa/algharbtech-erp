import { Badge, type Tone } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PoBillStatus, PoReceiptStatus, PoStatus } from "@/lib/purchase-query";

const statusTone: Record<PoStatus, Tone> = { rfq: "neutral", sent: "brand", toApprove: "warning", order: "success", cancel: "danger" };
const receiptTone: Record<Exclude<PoReceiptStatus, "none">, Tone> = { pending: "warning", partial: "brand", full: "success" };
const billTone: Record<Exclude<PoBillStatus, "no">, Tone> = { toBill: "warning", billed: "success" };

export function PoBadge({ status, dict }: { status: PoStatus; dict: Dictionary }) {
  return <Badge tone={statusTone[status]}>{dict.po.statuses[status]}</Badge>;
}

export function PoReceiptBadge({ status, dict }: { status: PoReceiptStatus; dict: Dictionary }) {
  if (status === "none") return <span className="text-ink-500">—</span>;
  return <Badge tone={receiptTone[status]}>{dict.po.receiptStatuses[status]}</Badge>;
}

export function PoBillBadge({ status, dict }: { status: PoBillStatus; dict: Dictionary }) {
  if (status === "no") return <span className="text-ink-500">—</span>;
  return <Badge tone={billTone[status]}>{dict.po.billStatuses[status]}</Badge>;
}
