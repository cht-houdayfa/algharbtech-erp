import "server-only";

// Data import, served by the algharb_import_ma addon: preview every row, then import the valid ones.

export type ImportAction = "create" | "update" | "skip" | "error";
export type ImportRow = {
  line: number;
  values: Record<string, string | number | boolean | null>;
  errors: string[];
  action: ImportAction;
  match?: { id: number; name: string };
};
export type ImportPreview = {
  columns: string[];
  unknown: string[];
  missing: string[];
  rows: ImportRow[];
  counts: Record<ImportAction, number>;
  can_import: boolean;
};
export type ImportResult = { created: number; updated: number; skipped: number; failed: { line: number; message: string }[] };

export const IMPORT_MODEL = "algharb.import";
export const PREVIEW_ROWS = 200;

/** Rows to show: errors first, then the rest in file order, at most PREVIEW_ROWS. */
export function previewRows(rows: ImportRow[]) {
  const order: Record<ImportAction, number> = { error: 0, create: 1, update: 1, skip: 1 };
  return [...rows].sort((a, b) => order[a.action] - order[b.action] || a.line - b.line).slice(0, PREVIEW_ROWS);
}
