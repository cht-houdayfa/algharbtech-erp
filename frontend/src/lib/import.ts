import "server-only";

// Data import, served by the algharb_import_ma addon: preview every row, then import the valid ones.

export type ImportAction = "create" | "update" | "skip" | "error";
export type ImportRow = {
  line: number;
  values: Record<string, string | number | boolean | null>;
  errors: string[];
  action: ImportAction;
  match?: { id: number; name: string };
  notes?: { code: string; name: string }[];
};
export type ImportPreview = {
  columns: string[];
  unknown: string[];
  missing: string[];
  rows: ImportRow[];
  counts: Record<ImportAction, number>;
  can_import: boolean;
  year?: string | null;
};
export type ImportResult = { created: number; updated: number; skipped: number; failed: { line: number; message: string }[] };

export const IMPORT_MODEL = "algharb.import";
export const SCHOOL_IMPORT_MODEL = "algharb.student";
export const PREVIEW_ROWS = 200;

/** Rows to show: errors first, then the rest in file order, at most PREVIEW_ROWS. */
export function previewRows(rows: ImportRow[]) {
  const order: Record<ImportAction, number> = { error: 0, create: 1, update: 1, skip: 1 };
  return [...rows].sort((a, b) => order[a.action] - order[b.action] || a.line - b.line).slice(0, PREVIEW_ROWS);
}

// ------------------------------------------------------------------ opening balances (algharb.opening)
export const OPENING_MODEL = "algharb.opening";
export type OpeningAction = "line" | "detail" | "skip" | "create" | "error";
export type OpeningRow = {
  line: number;
  values: Record<string, string | number | null>;
  errors: string[];
  action: OpeningAction;
  account?: { id: number; code: string; name: string };
  partner?: { id: number; name: string };
};
export type OpeningPart = { unknown: string[]; missing: string[]; rows: OpeningRow[]; total?: number } | null;
export type OpeningCheck = { kind: "asset_receivable" | "liability_payable"; balance: number; detail: number };
export type OpeningSummary = {
  date: string; debit: number; credit: number; difference: number; balancing_account: string;
  checks: OpeningCheck[]; errors: number; lines: number; existing: string | false; locked: boolean; can_import: boolean;
};
export type OpeningPreview = { balances: OpeningPart; items: OpeningPart; summary: OpeningSummary };
export type OpeningResult = { id: number; name: string; date: string; debit: number; credit: number; difference: number; lines: number };

/** Errors first, then file order, at most PREVIEW_ROWS. */
export function openingRows(rows: OpeningRow[]) {
  return [...rows].sort((a, b) => Number(b.action === "error") - Number(a.action === "error") || a.line - b.line).slice(0, PREVIEW_ROWS);
}
