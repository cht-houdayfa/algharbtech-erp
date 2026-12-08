import { describe, expect, it } from "vitest";
import { acceptedFile, isImportKind, isImportTab, isTemplateKind, templateCsv } from "./import-template";

describe("import template", () => {
  it("writes a BOM and semicolon header, quoting when needed", () => {
    expect(templateCsv({ name: "الاسم", note: 'Prix; "HT"' })).toBe('﻿الاسم;"Prix; ""HT"""\r\n');
  });

  it("accepts Excel and CSV files up to 5 MB", () => {
    expect(acceptedFile("clients.XLSX", 1000)).toBe(true);
    expect(acceptedFile("clients.csv", 0)).toBe(false);
    expect(acceptedFile("clients.pdf", 1000)).toBe(false);
    expect(acceptedFile("big.csv", 6 * 1024 * 1024)).toBe(false);
    expect(isImportKind("products")).toBe(true);
    expect(isImportKind("invoices")).toBe(false);
    expect(isImportTab("opening")).toBe(true);
    expect(isImportKind("opening")).toBe(false);
    expect(isTemplateKind("balances")).toBe(true);
  });
});
