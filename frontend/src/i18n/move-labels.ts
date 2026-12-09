import type { Dictionary } from "./dictionaries";
import type { MoveKind } from "@/lib/invoice-query";

// Vendor bills reuse the invoice screens: these swap in the purchase wording (supplier, bill date...).

export function moveLabels(dict: Dictionary, kind: MoveKind): Dictionary["invoices"] {
  const t = dict.invoices;
  if (kind === "sale") return t;
  const b = dict.bills;
  return {
    ...t, title: b.title, search: b.search, count: b.count, empty: b.empty, back: b.back, notFound: b.notFound,
    draftNumber: b.draftNumber, columns: { ...t.columns, customer: b.supplier },
    customer: b.supplier, ref: b.supplierRef, date: b.date, validated: b.validated, journal: b.journal,
    errors: { ...t.errors, generic: b.errors.generic },
  };
}

export function formLabels(dict: Dictionary, kind: MoveKind): Dictionary["invoice"] {
  const t = dict.invoice;
  if (kind === "sale") return t;
  const b = dict.bills;
  return {
    ...t, title: b.newTitle, customer: b.supplier, customerPlaceholder: b.supplierPlaceholder, date: b.date,
    lines: b.lines, validate: b.validate, sampleLine: b.sampleLine, exempt: b.noVat,
    country: b.country, abroadNoIce: b.abroadNoIce,
    errors: { ...t.errors, ...b.errors },
  };
}
