import { Badge, type Tone } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import type { SaleInvoiceStatus, SaleStatus } from "@/lib/sale-query";

const statusTone: Record<SaleStatus, Tone> = { quotation: "neutral", sent: "brand", order: "success", cancel: "danger" };
const invoiceTone: Record<SaleInvoiceStatus, Tone> = { toInvoice: "warning", invoiced: "success", upselling: "brand", no: "neutral" };

export function SaleBadge({ status, dict }: { status: SaleStatus; dict: Dictionary }) {
  return <Badge tone={statusTone[status]}>{dict.sales.statuses[status]}</Badge>;
}

export function SaleInvoiceBadge({ status, dict }: { status: SaleInvoiceStatus; dict: Dictionary }) {
  if (status === "no") return <span className="text-ink-500">—</span>;
  return <Badge tone={invoiceTone[status]}>{dict.sales.invoiceStatuses[status]}</Badge>;
}
