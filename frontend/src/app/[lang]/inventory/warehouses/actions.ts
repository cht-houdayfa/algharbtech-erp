"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseWarehouseCode } from "@/lib/warehouse-query";

export type WarehouseFormState = { error?: string; values?: Record<string, string> };

export async function createWarehouse(_prev: WarehouseFormState, form: FormData): Promise<WarehouseFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const values = Object.fromEntries(["name", "code", "street", "city"].map((k) => [k, String(form.get(k) ?? "").slice(0, 128)]));
  if (!values.name.trim()) return { error: "name", values };
  const code = parseWarehouseCode(values.code);
  if (!code) return { error: "code", values };
  if (!odooConfigured()) return { error: "demo", values };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "stock.warehouse", "algharb_warehouse_create", {
      vals: { name: values.name.trim(), code, street: values.street.trim(), city: values.city.trim() },
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), values };
  }
  redirect(`/${lang}/inventory/warehouses?created=${encodeURIComponent(values.name.trim())}`);
}
