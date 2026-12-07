import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

export type PendingOrder = {
  id: number; name: string; supplier: string; total: number; requestedBy: string; date: string | false; lines: number;
};
export type ApprovalRule = { enabled: boolean; amount: number; canEdit: boolean };
export type Approvals = { source: "odoo" | "demo"; canApprove: boolean; orders: PendingOrder[]; rule: ApprovalRule };

export async function getApprovals(locale: Locale, key: string | null): Promise<Approvals> {
  if (!odooConfigured() || !key) {
    return {
      source: "demo", canApprove: true, rule: { enabled: true, amount: 20000, canEdit: true },
      orders: [{ id: 2, name: "P00003", supplier: "Maghreb Emballage", total: 64800, requestedBy: "Youssef", date: "2026-12-07", lines: 2 }],
    };
  }
  const [inbox, rule] = await Promise.all([
    odoo<{ canApprove: boolean; orders: PendingOrder[] }>(key, "purchase.order", "algharb_approvals", {}, locale),
    approvalRule(key),
  ]);
  return { source: "odoo", ...inbox, rule };
}

export function approvalRule(key: string): Promise<ApprovalRule> {
  return odoo<ApprovalRule>(key, "res.company", "algharb_approval_settings", {});
}
