import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Bank reconciliation screen data, served by the algharb_bank_ma addon in one call per journal.

export type Candidate = {
  id: number; move_id: number; move_name: string; move_type: string; ref: string; partner: string;
  date: string | false; due: string | false; residual: number; score: number;
};
export type BankLine = {
  id: number; date: string; label: string; amount: number; residual: number; partner: string;
  matched: string[]; other: string[]; candidates?: Candidate[];
};
export type BankOverview = { source: "odoo" | "demo"; open_count: number; open: BankLine[]; done: BankLine[] };
export type BankJournal = { id: number; name: string };

export async function bankJournals(locale: Locale, key: string | null): Promise<BankJournal[]> {
  if (!odooConfigured() || !key) return [{ id: 1, name: "Banque" }];
  return odoo<BankJournal[]>(key, "account.journal", "search_read", {
    domain: [["type", "=", "bank"]], fields: ["name"], order: "sequence, id",
  }, locale);
}

export async function bankOverview(locale: Locale, key: string | null, journalId: number): Promise<BankOverview> {
  if (!odooConfigured() || !key) return DEMO;
  const data = await odoo<Omit<BankOverview, "source">>(
    key, "account.bank.statement.line", "algharb_reconcile_overview", { journal_id: journalId, limit: 30 }, locale);
  return { source: "odoo", ...data };
}

/** Parses the journal query parameter against the journals the user can see. */
export function pickJournal(journals: BankJournal[], value: unknown): BankJournal | null {
  const id = Number(Array.isArray(value) ? value[0] : value);
  return journals.find((j) => j.id === id) ?? journals[0] ?? null;
}

const DEMO: BankOverview = {
  source: "demo",
  open_count: 3,
  open: [
    { id: 1, date: "2026-12-03", label: "VIR RECU SOUK PRO SARL FAC/2026/0412", amount: 48600, residual: 48600, partner: "",
      matched: [], other: [], candidates: [
        { id: 11, move_id: 1, move_name: "FAC/2026/0412", move_type: "out_invoice", ref: "", partner: "Souk Pro SARL",
          date: "2026-12-04", due: "2027-01-03", residual: 48600, score: 110 },
      ] },
    { id: 2, date: "2026-12-04", label: "PRLV MAROC BUREAUTIQUE MB-2026-118", amount: -14400, residual: 14400, partner: "",
      matched: [], other: [], candidates: [
        { id: 12, move_id: 101, move_name: "FACF/2026/12/0007", move_type: "in_invoice", ref: "MB-2026-118",
          partner: "Maroc Bureautique SARL", date: "2026-12-03", due: "2027-01-02", residual: 14400, score: 110 },
      ] },
    { id: 3, date: "2026-12-05", label: "FRAIS TENUE DE COMPTE", amount: -45, residual: 45, partner: "", matched: [], other: [], candidates: [] },
  ],
  done: [
    { id: 4, date: "2026-12-02", label: "VIR RECU OASIS AGRO", amount: 126000, residual: 0, partner: "Oasis Agro SA",
      matched: ["FAC/2026/0411"], other: [] },
  ],
};
