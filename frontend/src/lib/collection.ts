import "server-only";
import type { Locale } from "@/i18n/config";
import { BUCKETS, type Bucket } from "./collection-query";
import { odoo, odooConfigured } from "./odoo";

// Customer receivables collection, served by the algharb_collection_ma addon (methods on res.partner).

const MODEL = "res.partner";
export { BUCKETS, type Bucket };
export type Level = 1 | 2 | 3;
type Money = { total: number; overdue: number; oldest_days: number; buckets: Record<Bucket, number> };

/** Open credits (credit notes, payments not yet matched) are deducted from the overdue amount. */
type Credits = { credits: number; net_overdue: number };
type Flags = { auto: boolean; attach_pdf: boolean };

export type CustomerRow = Money & Credits & {
  id: number; name: string; email: string; invoices: number; level: number; last_reminder: string | false;
  promise_date: string | false; suggested_level: Level | null;
};
export type CollectionOverview = {
  source: "odoo" | "demo"; totals: Money & Credits; customers: CustomerRow[]; count: number; to_remind: number;
  level_days: [number, number, number]; can_send: boolean; can_configure: boolean;
} & Flags;
export type CreditLine = { id: number; name: string; ref: string; date: string; kind: "refund" | "payment"; amount: number };
export type OpenInvoice = {
  id: number; name: string; ref: string; invoice_date: string; due_date: string; amount_total: number; residual: number;
  days_overdue: number; level: number; last_reminder: string | false; promise_date: string | false; promise_note: string;
  next_level: Level | null;
};
export type BucketInvoices = {
  bucket: Bucket; count: number; total: number; invoices: (OpenInvoice & { customer_id: number; customer: string })[];
};
export type CustomerDetail = Money & Credits & Flags & {
  source: "odoo" | "demo"; id: number; name: string; email: string; phone: string; ice: string; lang: string;
  invoices: OpenInvoice[]; credit_lines: CreditLine[]; suggested_level: Level | null; level_days: [number, number, number]; can_send: boolean;
  reminders: {
    id: number; date: string; level: Level; amount: number; email: string; user: string; invoices: string[]; state: string;
    auto: boolean; credits: number; pdf: number;
  }[];
};

export async function getCollectionOverview(locale: Locale, key: string | null): Promise<CollectionOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<CollectionOverview, "source">>(key, MODEL, "algharb_collection_overview", {}, locale)) };
}

/** The open invoices behind one ageing bracket. */
export async function getCollectionBucket(locale: Locale, key: string | null, bucket: Bucket): Promise<BucketInvoices> {
  if (!odooConfigured() || !key) return demoBucket(bucket);
  return odoo<BucketInvoices>(key, MODEL, "algharb_collection_bucket", { name: bucket }, locale);
}

export async function getCollectionCustomer(locale: Locale, key: string | null, id: number): Promise<CustomerDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<CustomerDetail, "source">>(key, MODEL, "algharb_collection_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const buckets = (b: Partial<Record<Bucket, number>>) => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, ...b });
const DEMO_CUSTOMERS: CustomerRow[] = [
  { id: 1, name: "Hôtel Atlas Agadir", email: "compta@hotel-atlas.ma", invoices: 3, level: 1, last_reminder: "2026-11-20",
    promise_date: false, suggested_level: 2, credits: 4500, net_overdue: 31500, total: 48600, overdue: 36000, oldest_days: 41, buckets: buckets({ current: 12600, d1_30: 9000, d31_60: 27000 }) },
  { id: 2, name: "Pharmacie Ibn Sina", email: "contact@ibnsina.ma", invoices: 1, level: 0, last_reminder: false,
    promise_date: false, suggested_level: 1, credits: 0, net_overdue: 7800, total: 7800, overdue: 7800, oldest_days: 12, buckets: buckets({ d1_30: 7800 }) },
  { id: 3, name: "Riad Dar Souss", email: "", invoices: 2, level: 0, last_reminder: false, promise_date: "2026-12-18",
    suggested_level: null, credits: 0, net_overdue: 15000, total: 15000, overdue: 15000, oldest_days: 95, buckets: buckets({ d90_plus: 15000 }) },
];
const DEMO_OVERVIEW: CollectionOverview = {
  source: "demo", customers: DEMO_CUSTOMERS, count: 3, to_remind: 2, level_days: [7, 30, 60], can_send: true, can_configure: true,
  auto: false, attach_pdf: true,
  totals: { total: 71400, overdue: 58800, credits: 4500, net_overdue: 54300, oldest_days: 95, buckets: buckets({ current: 12600, d1_30: 16800, d31_60: 27000, d90_plus: 15000 }) },
};
const DEMO_DETAIL: CustomerDetail = {
  ...DEMO_CUSTOMERS[0], source: "demo", phone: "+212 528 00 00 00", ice: "001525874000045", lang: "fr_FR", level_days: [7, 30, 60], can_send: true,
  auto: false, attach_pdf: true,
  credit_lines: [{ id: 21, name: "AV/2026/00003", ref: "Retour linge", date: "2026-11-28", kind: "refund", amount: 4500 }],
  invoices: [
    { id: 11, name: "FAC/2026/10/0012", ref: "", invoice_date: "2026-09-29", due_date: "2026-10-29", amount_total: 27000, residual: 27000,
      days_overdue: 41, level: 1, last_reminder: "2026-11-20", promise_date: false, promise_note: "", next_level: 2 },
    { id: 12, name: "FAC/2026/11/0031", ref: "BC-778", invoice_date: "2026-10-26", due_date: "2026-11-25", amount_total: 9000, residual: 9000,
      days_overdue: 14, level: 1, last_reminder: "2026-11-20", promise_date: false, promise_note: "", next_level: null },
    { id: 13, name: "FAC/2026/12/0004", ref: "", invoice_date: "2026-12-03", due_date: "2027-01-02", amount_total: 12600, residual: 12600,
      days_overdue: 0, level: 0, last_reminder: false, promise_date: false, promise_note: "", next_level: null },
  ],
  suggested_level: 2,
  reminders: [{ id: 1, date: "2026-11-20 09:12:00", level: 1, amount: 36000, email: "compta@hotel-atlas.ma", user: "Salma Idrissi",
    invoices: ["FAC/2026/10/0012", "FAC/2026/11/0031"], state: "sent", auto: false, credits: 0, pdf: 2 }],
};

const DEMO_INVOICES: BucketInvoices["invoices"] = [
  { ...DEMO_DETAIL.invoices[0], id: 15, name: "FAC/2026/08/0007", invoice_date: "2026-08-06", due_date: "2026-09-05", amount_total: 15000,
    residual: 15000, days_overdue: 95, level: 0, last_reminder: false, promise_date: "2026-12-18", next_level: null, customer_id: 3, customer: "Riad Dar Souss" },
  ...DEMO_DETAIL.invoices.map((i) => ({ ...i, customer_id: DEMO_DETAIL.id, customer: DEMO_DETAIL.name })),
  { ...DEMO_DETAIL.invoices[1], id: 14, name: "FAC/2026/10/0028", ref: "", invoice_date: "2026-10-28", due_date: "2026-11-27", amount_total: 7800,
    residual: 7800, days_overdue: 12, level: 0, last_reminder: false, next_level: 1, customer_id: 2, customer: "Pharmacie Ibn Sina" },
];
const demoBucketOf = (days: number): Bucket =>
  days <= 0 ? "current" : days <= 30 ? "d1_30" : days <= 60 ? "d31_60" : days <= 90 ? "d61_90" : "d90_plus";
function demoBucket(bucket: Bucket): BucketInvoices {
  const invoices = DEMO_INVOICES.filter((i) => demoBucketOf(i.days_overdue) === bucket);
  return { bucket, count: invoices.length, total: invoices.reduce((n, i) => n + i.residual, 0), invoices };
}
