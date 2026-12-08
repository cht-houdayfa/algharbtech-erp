import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Payroll declarations, served by the algharb_payroll_ma addon (HR managers only, by Odoo access rights).

const CNSS = "algharb.cnss.declaration";
const IR = "algharb.ir.declaration";

export type CnssRow = {
  id: number; name: string; affiliate: string; month: string | false; deadline: string | false;
  state: "draft" | "loaded" | "generated"; employee_count: number; total_days: number; total_gross: number;
  total_capped: number; warning_count: number; has_file: boolean; filename: string; source_filename: string;
};
export type CnssLine = {
  id: number; kind: "existing" | "entrant"; employee: string; employee_id: number | false; cnss_number: string;
  cnss_name: string; cin: string; days: number; gross: number; capped: number; warning: string;
};
export type CnssDetail = CnssRow & { source: "odoo" | "demo"; lines: CnssLine[] };

export const DECLARANT_FIELDS = [
  "ma_if", "ma_dgi_commune_code", "ma_representative_last_name", "ma_representative_first_name",
  "ma_representative_cin", "street", "city",
] as const;
export type DeclarantField = (typeof DECLARANT_FIELDS)[number];

export type IrRow = {
  id: number; year: number; state: "draft" | "computed" | "generated"; employee_count: number;
  total_taxable: number; total_ir: number; deadline: string; has_file: boolean; filename: string;
};
export type IrOverview = { source: "odoo" | "demo"; suggested_year: number; declarations: IrRow[]; missing: DeclarantField[] };
export type IrLine = {
  id: number; employee: string; cin: string; cnss_number: string; payslips: number; days: number;
  taxable_gross: number; frais_pro: number; social: number; net_taxable: number; ir: number; warning: string;
};
export type IrDetail = IrRow & { source: "odoo" | "demo"; tax_id: string; cnss_number: string; missing: DeclarantField[]; lines: IrLine[] };

async function exists(key: string, model: string, id: number) {
  const found = await odoo<number[]>(key, model, "search", { domain: [["id", "=", id]], limit: 1 });
  return found.length > 0;
}

export async function getCnssDeclarations(locale: Locale, key: string | null): Promise<{ source: "odoo" | "demo"; rows: CnssRow[] }> {
  if (!odooConfigured() || !key) return { source: "demo", rows: [DEMO_CNSS] };
  return { source: "odoo", rows: await odoo<CnssRow[]>(key, CNSS, "algharb_cnss_list", {}, locale) };
}

export async function getCnssDeclaration(locale: Locale, key: string | null, id: number): Promise<CnssDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_CNSS.id ? DEMO_CNSS_DETAIL : null;
  if (!(await exists(key, CNSS, id))) return null;
  return { source: "odoo", ...(await odoo<Omit<CnssDetail, "source">>(key, CNSS, "algharb_cnss_detail", { ids: [id] }, locale)) };
}

export async function getIrOverview(locale: Locale, key: string | null): Promise<IrOverview> {
  if (!odooConfigured() || !key) return DEMO_IR_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<IrOverview, "source">>(key, IR, "algharb_ir_list", {}, locale)) };
}

export async function getIrDeclaration(locale: Locale, key: string | null, id: number): Promise<IrDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_IR.id ? DEMO_IR_DETAIL : null;
  if (!(await exists(key, IR, id))) return null;
  return { source: "odoo", ...(await odoo<Omit<IrDetail, "source">>(key, IR, "algharb_ir_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const DEMO_CNSS: CnssRow = {
  id: 1, name: "DS 2468107 11/2026", affiliate: "2468107", month: "2026-11-01", deadline: "2026-12-10", state: "loaded",
  employee_count: 3, total_days: 70, total_gross: 23500, total_capped: 15500, warning_count: 1, has_file: false,
  filename: "", source_filename: "AFFEBDS_2468107_202611.txt",
};
const DEMO_CNSS_DETAIL: CnssDetail = {
  ...DEMO_CNSS, source: "demo",
  lines: [
    { id: 1, kind: "existing", employee: "Amine Alaoui", employee_id: 1, cnss_number: "150077249", cnss_name: "ALAOUI AMINE",
      cin: "BK204518", days: 26, gross: 12000, capped: 6000, warning: "" },
    { id: 2, kind: "existing", employee: "Fatima Zahra Bennani", employee_id: 2, cnss_number: "186640785", cnss_name: "BENNANI FATIMA ZAHRA",
      cin: "BE118765", days: 26, gross: 8500, capped: 6000, warning: "" },
    { id: 3, kind: "entrant", employee: "سارة الإدريسي", employee_id: 3, cnss_number: "", cnss_name: "", cin: "",
      days: 18, gross: 3000, capped: 3000, warning: "Name in Latin letters missing" },
  ],
};
const DEMO_IR: IrRow = {
  id: 1, year: 2025, state: "computed", employee_count: 2, total_taxable: 246000, total_ir: 31420, deadline: "2026-02-28",
  has_file: false, filename: "",
};
const DEMO_IR_OVERVIEW: IrOverview = { source: "demo", suggested_year: 2025, declarations: [DEMO_IR], missing: ["ma_dgi_commune_code"] };
const DEMO_IR_DETAIL: IrDetail = {
  ...DEMO_IR, source: "demo", tax_id: "40123456", cnss_number: "2468107", missing: ["ma_dgi_commune_code"],
  lines: [
    { id: 1, employee: "Amine Alaoui", cin: "BK204518", cnss_number: "150077249", payslips: 12, days: 312, taxable_gross: 144000,
      frais_pro: 35000, social: 7980, net_taxable: 101020, ir: 21650, warning: "" },
    { id: 2, employee: "Fatima Zahra Bennani", cin: "BE118765", cnss_number: "186640785", payslips: 12, days: 312, taxable_gross: 102000,
      frais_pro: 26520, social: 6890, net_taxable: 68590, ir: 9770, warning: "" },
  ],
};
