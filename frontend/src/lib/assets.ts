import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Fixed assets register and depreciation, served by the algharb_assets_ma addon.

const MODEL = "algharb.asset";

export type AssetState = "running" | "closed" | "disposed";
export type AssetCategory = {
  id: number; key: string | false; name: string; years: number; account_id: number; passenger_car: boolean; degressive_allowed: boolean;
};
export type AssetRow = {
  id: number; code: string; name: string; category: string; category_id: number; category_key: string | false;
  acquisition_date: string; gross: number; depreciated: number; net: number; state: AssetState;
  method: "linear" | "degressive"; years: number; bill: { id: number; name: string } | false;
};
export type AssetClosing = { date: string; pending: number; pending_count: number; year_depreciation: number; car_addback: number };
export type AssetsOverview = {
  source: "odoo" | "demo"; can_manage: boolean; categories: AssetCategory[]; assets: AssetRow[];
  totals: { gross: number; depreciated: number; net: number }; closings: AssetClosing[]; car_cap: number; today: string;
};
export type AssetLine = {
  date: string; months: number; amount: number; cumulative: number; net: number; non_deductible: number;
  move: { id: number; name: string } | false;
};
export type AssetDetail = AssetRow & {
  source: "odoo" | "demo"; start_date: string; partner: string | false; opening_date: string | false; opening_depreciation: number;
  passenger_car: boolean; car_cap: number; degressive_allowed: boolean; editable: boolean; can_manage: boolean;
  disposal: { date: string; price: number; move: { id: number; name: string } | false } | false; lines: AssetLine[];
};

export async function getAssetsOverview(locale: Locale, key: string | null): Promise<AssetsOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<AssetsOverview, "source">>(key, MODEL, "algharb_assets_overview", {}, locale)) };
}

export async function getAsset(locale: Locale, key: string | null, id: number): Promise<AssetDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<AssetDetail, "source">>(key, MODEL, "algharb_asset_detail", { asset_id: id }, locale)) };
}

/** Categories offered on fixed asset lines of a vendor bill; none when the register is not installed. */
export async function getAssetCategories(locale: Locale, key: string | null): Promise<AssetCategory[]> {
  if (!odooConfigured() || !key) return DEMO_CATEGORIES;
  try {
    return await odoo<AssetCategory[]>(key, MODEL, "algharb_asset_categories", {}, locale);
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ demo data
const DEMO_CATEGORIES: AssetCategory[] = [
  { id: 1, key: "computers", name: "Matériel informatique", years: 5, account_id: 1, passenger_car: false, degressive_allowed: true },
  { id: 2, key: "furniture", name: "Mobilier de bureau", years: 10, account_id: 2, passenger_car: false, degressive_allowed: true },
  { id: 3, key: "vehicles", name: "Véhicules utilitaires", years: 5, account_id: 3, passenger_car: false, degressive_allowed: true },
  { id: 4, key: "cars", name: "Voitures de tourisme", years: 5, account_id: 3, passenger_car: true, degressive_allowed: false },
];
const demoRow: AssetRow = {
  id: 1, code: "IMMO/2026/0001", name: "Serveur Dell PowerEdge", category: "Matériel informatique", category_id: 1,
  category_key: "computers", acquisition_date: "2026-07-15", gross: 12000, depreciated: 0, net: 12000, state: "running",
  method: "linear", years: 5, bill: { id: 1, name: "ACH/2026/12/0003" },
};
const DEMO_OVERVIEW: AssetsOverview = {
  source: "demo", can_manage: true, categories: DEMO_CATEGORIES,
  assets: [demoRow, {
    ...demoRow, id: 2, code: "IMMO/2026/0002", name: "Camion Isuzu NPR", category: "Véhicules utilitaires", category_id: 3,
    category_key: "vehicles", acquisition_date: "2024-01-10", gross: 300000, depreciated: 120000, net: 180000, bill: false,
  }],
  totals: { gross: 312000, depreciated: 120000, net: 192000 },
  closings: [
    { date: "2025-12-31", pending: 0, pending_count: 0, year_depreciation: 0, car_addback: 0 },
    { date: "2026-12-31", pending: 61200, pending_count: 2, year_depreciation: 61200, car_addback: 0 },
  ],
  car_cap: 400000, today: "2026-12-09",
};
const DEMO_DETAIL: AssetDetail = {
  ...demoRow, source: "demo", start_date: "2026-07-15", partner: "Atlas Informatique", opening_date: false, opening_depreciation: 0,
  passenger_car: false, car_cap: 400000, degressive_allowed: true, editable: true, can_manage: true, disposal: false,
  lines: [
    ["2026-12-31", 6, 1200], ["2027-12-31", 12, 2400], ["2028-12-31", 12, 2400], ["2029-12-31", 12, 2400], ["2030-12-31", 12, 2400], ["2031-06-30", 6, 1200],
  ].reduce<AssetLine[]>((acc, [date, months, amount]) => {
    const cumulative = (acc.at(-1)?.cumulative ?? 0) + Number(amount);
    return [...acc, { date: String(date), months: Number(months), amount: Number(amount), cumulative, net: 12000 - cumulative, non_deductible: 0, move: false }];
  }, []),
};
