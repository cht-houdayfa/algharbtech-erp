// Pure helpers for the data import page (shared by the server and the browser).

export const IMPORT_KINDS = ["contacts", "products"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function isImportKind(value: unknown): value is ImportKind {
  return typeof value === "string" && (IMPORT_KINDS as readonly string[]).includes(value);
}

function cell(text: string) {
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The downloadable template: a header row in the user's language, separated by semicolons
 * (what Excel expects with French or Arabic regional settings), with a UTF-8 BOM so Excel shows Arabic.
 */
export function templateCsv(columns: Record<string, string>) {
  return `﻿${Object.values(columns).map(cell).join(";")}\r\n`;
}

export function acceptedFile(name: string, size: number) {
  return /\.(xlsx|xlsm|csv|txt)$/i.test(name) && size > 0 && size <= MAX_IMPORT_BYTES;
}
