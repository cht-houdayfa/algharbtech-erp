import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured, odooUrl } from "./odoo";
import type { Role } from "./settings-form";
import { currentDb, routeHeaders } from "./tenant";

// Settings screen, served by the algharb_settings_ma addon.

export type CompanySettings = {
  source: "odoo" | "demo";
  values: Record<string, string | number>;
  fields: string[];
  selections: Record<string, string[]>;
  has_logo: boolean; logo_version: string; currency: string; can_edit: boolean;
};
export type UserRow = {
  id: number; name: string; login: string; email: string; active: boolean; roles: Role[];
  me: boolean; pending: boolean; last_login: string | false; teacher?: boolean;
  /** The invitation link still waiting (when it stops working), or null. */
  invite?: { expires: string; sent_at: string | null } | null;
};
/** Accounts managed from the school's own screens (teachers, bus crews, parents); null without the school module. */
export type SchoolAccounts = { teachers: number; crew: number; parents: number };
export type UsersData = {
  source: "odoo" | "demo"; users: UserRow[]; roles: Role[]; max_users: number; active_count: number;
  school_accounts?: SchoolAccounts | null;
  /** The school's teachers without a login, for the "teacher" role (null without the school). */
  teachers?: { id: number; name: string; email: string }[] | null;
};

export async function getCompanySettings(locale: Locale, key: string | null): Promise<CompanySettings> {
  if (!odooConfigured() || !key) return DEMO_COMPANY;
  const data = await odoo<Omit<CompanySettings, "source">>(key, "res.company", "algharb_settings", {}, locale);
  return { source: "odoo", ...data };
}

export async function getUsers(locale: Locale, key: string | null): Promise<UsersData> {
  if (!odooConfigured() || !key) return DEMO_USERS;
  const data = await odoo<Omit<UsersData, "source">>(key, "res.users", "algharb_users", {}, locale);
  return { source: "odoo", ...data };
}

// ------------------------------------------------------------------ invitations (public)
export type InviteInfo = { ok: true; name: string; login: string; company: string } | { ok: false; error: string };

export async function invitePost<T>(path: "/algharb/invite/info" | "/algharb/invite/accept", params: Record<string, string>): Promise<T | null> {
  if (!odooConfigured()) return null;
  try {
    const res = await fetch(odooUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...routeHeaders(await currentDb()) },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params }),
      cache: "no-store",
    });
    const reply = (await res.json()) as { result?: T };
    return reply.result ?? null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ demo data
const DEMO_COMPANY: CompanySettings = {
  source: "demo",
  values: { name: "Atlas Distribution SARL", ma_legal_form: "SARL", ma_capital: 100000, street: "12, Bd Zerktouni", street2: "",
    city: "Casablanca", zip: "20000", phone: "+212 522 00 00 00", email: "contact@atlas.ma", website: "", ma_ice: "001234567000089",
    ma_if: "12345678", ma_rc: "123456", ma_tp: "34567890", ma_cnss: "1234567", ma_vat_regime: "cash", ma_vat_periodicity: "monthly" },
  fields: ["name", "ma_legal_form", "ma_capital", "street", "street2", "city", "zip", "phone", "email", "website",
    "ma_vat_regime", "ma_vat_periodicity", "ma_ice", "ma_if", "ma_rc", "ma_tp", "ma_cnss"],
  selections: { ma_vat_regime: ["cash", "accrual"], ma_vat_periodicity: ["monthly", "quarterly"] },
  has_logo: false, logo_version: "0", currency: "MAD", can_edit: true,
};
const DEMO_USERS: UsersData = {
  source: "demo", roles: ["admin", "accountant", "sales", "purchase", "stock", "hr"], max_users: 10, active_count: 3,
  users: [
    { id: 2, name: "Salma Idrissi", login: "salma@atlas.ma", email: "salma@atlas.ma", active: true, roles: ["admin"], me: true, pending: false, last_login: "2026-12-08T09:00:00" },
    { id: 6, name: "Youssef Amrani", login: "youssef@atlas.ma", email: "youssef@atlas.ma", active: true, roles: ["purchase", "stock"], me: false, pending: false, last_login: "2026-12-07T15:30:00" },
    { id: 7, name: "Nadia Berrada", login: "nadia@atlas.ma", email: "nadia@atlas.ma", active: true, roles: ["accountant"], me: false, pending: true, last_login: false },
  ],
};
