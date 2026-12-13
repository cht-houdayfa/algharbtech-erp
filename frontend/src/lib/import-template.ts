// Pure helpers for the data import page (shared by the server and the browser).

export const IMPORT_KINDS = ["contacts", "products", "employees"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
/** Tabs of the import page: the two record imports, then the opening balances. */
export const IMPORT_TABS = [...IMPORT_KINDS, "opening"] as const;
export type ImportTab = (typeof IMPORT_TABS)[number];
/** The school's lists (algharb_school_ma), imported from the School area. */
export const SCHOOL_IMPORT_KINDS = ["students", "teachers", "subjects", "timetable", "competencies"] as const;
export type SchoolImportKind = (typeof SCHOOL_IMPORT_KINDS)[number];
/** Downloadable templates: one per file the pages read. */
export const TEMPLATE_KINDS = [...IMPORT_KINDS, "balances", "items", ...SCHOOL_IMPORT_KINDS] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export function isImportTab(value: unknown): value is ImportTab {
  return typeof value === "string" && (IMPORT_TABS as readonly string[]).includes(value);
}

export function isTemplateKind(value: unknown): value is TemplateKind {
  return typeof value === "string" && (TEMPLATE_KINDS as readonly string[]).includes(value);
}
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function isSchoolImportKind(value: unknown): value is SchoolImportKind {
  return typeof value === "string" && (SCHOOL_IMPORT_KINDS as readonly string[]).includes(value);
}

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
