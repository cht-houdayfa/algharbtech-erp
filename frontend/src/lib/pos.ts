import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";

// The till, served by the algharb_pos_ma addon (Odoo's Point of Sale). No demo data: it needs Odoo.

export type PosMethod = { id: number; name: string; type: "cash" | "bank" | "pay_later" };
export type SessionSummary = {
  id: number; name: string; register: string; register_id: number; state: "opening_control" | "open" | "closing_control" | "closed";
  user: string; start: string | false; stop: string | false; orders: number; total: number; currency: string;
};
export type Register = { id: number; name: string; warehouse: string; session: SessionSummary | false; methods: PosMethod[]; credit: boolean };
export type PosOverview = { registers: Register[]; closed: SessionSummary[]; can_manage: boolean };
export type TaxRow = { rate: number; base: number; amount: number };
export type SessionDetail = SessionSummary & {
  taxes: TaxRow[]; untaxed: number; tax: number;
  methods: { id: number; name: string; type: string; amount: number; count: number }[];
  opening_cash: number; cash_expected: number; cash_counted: number | false; cash_difference: number | false;
  company: string; warehouse: string; register_methods: PosMethod[];
  list: { id: number; name: string; date: string; total: number; methods: string; refund: boolean; customer: string; invoice: string }[];
  debt_payments: { id: number; customer_id: number; customer: string; amount: number; method: string; type: string; date: string; user: string }[];
  cash_moves: { id: number; reason: string; amount: number; date: string; user: string }[];
};
export type Ticket = {
  id: number; name: string; date: string; register: string; session_id: number; session: string; cashier: string; customer: string;
  company: { name: string; street: string; city: string; phone: string; ice: string; if: string; rc: string };
  refund: boolean; refunded_order: { id: number; name: string } | false; refunds: { id: number; name: string }[];
  invoice: { id: number; name: string } | false; customer_ice: string; can_refund: boolean; methods: PosMethod[];
  lines: { id: number; refundable: number; lot: string; name: string; qty: number; discount: number; unit: number; total: number; uom: string; weighed: boolean }[];
  taxes: TaxRow[]; untaxed: number; tax: number; total: number;
  payments: { method: string; type: string; amount: number }[]; change: number; currency: string;
  /** What the customer owes now; false when the sale did not touch their account. */
  balance: number | false;
};

export function posOverview(locale: Locale, key: string) {
  return odoo<PosOverview>(key, "pos.config", "algharb_pos_overview", {}, locale);
}

export function sessionDetail(locale: Locale, key: string, id: number) {
  return odoo<SessionDetail>(key, "pos.session", "algharb_pos_session_detail", { ids: [id] }, locale);
}

export function ticket(locale: Locale, key: string, id: number) {
  return odoo<Ticket>(key, "pos.order", "algharb_pos_ticket", { ids: [id] }, locale);
}
