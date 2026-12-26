import "server-only";
import type { Locale } from "@/i18n/config";
import { PAGE_SIZE } from "./invoice-query";
import { odoo } from "./odoo";
import type { PosMethod } from "./pos";

// Customers' accounts at the till (the grocer's notebook), served by algharb_pos_ma. No demo data: it needs Odoo.

export type DebtRow = { id: number; name: string; phone: string; balance: number; last_payment: string | false; last_amount: number };
export type DebtList = { rows: DebtRow[]; total: number; count: number; sum: number; currency: string };
export type DebtEntry = {
  kind: "sale" | "refund" | "invoice" | "payment" | "other"; ref: string; order_id: number | false; invoice_id: number | false;
  date: string; amount: number; products: string;
};
export type DebtDetail = {
  id: number; name: string; phone: string; balance: number; currency: string; entries: DebtEntry[];
  tills: { id: number; register: string; methods: PosMethod[] }[];
};
export type ShopDay = {
  sales: number; orders: number; cash: number; card: number; credit: number; debts_paid: number; debts_total: number; debtors: number;
  top_debtors: { id: number; name: string; phone: string; balance: number }[];
  tills: { id: number; register: string; user: string; start: string | false; cash: number }[]; currency: string;
};

export function shopToday(locale: Locale, key: string) {
  return odoo<ShopDay>(key, "pos.config", "algharb_pos_today", {}, locale);
}

export function listDebts(locale: Locale, key: string, query: string, page: number) {
  return odoo<DebtList>(key, "res.partner", "algharb_debt_list", { query: query.slice(0, 100), offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE }, locale);
}

export function debtDetail(locale: Locale, key: string, id: number) {
  return odoo<DebtDetail>(key, "res.partner", "algharb_debt_detail", { ids: [id] }, locale);
}
