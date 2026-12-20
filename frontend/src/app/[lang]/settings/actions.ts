"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseCompanyForm, parseRoles, validEmail } from "@/lib/settings-form";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

export type SettingsState = {
  error?: string; invalid?: string[]; url?: string; emailed?: boolean; name?: string; done?: boolean;
  invite?: { expires: string; sent_at: string | null } | null;
  /** What was typed, so a refused form shows it again (React resets forms after an action). */
  values?: Record<string, string>;
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const MAX_LOGO = 1024 * 1024;
const typed = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((n) => [n, String(form.get(n) ?? "").slice(0, 300)]));

async function context(form: FormData): Promise<{ lang: Locale; key: string | null } | null> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo lets the company's administrators only.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

async function call(ctx: { lang: Locale; key: string | null }, model: string, method: string, params: Record<string, unknown>) {
  if (!ctx.key) return { error: "demo" } as const;
  try {
    return { result: await odoo<unknown>(ctx.key, model, method, params, ctx.lang) } as const;
  } catch (e) {
    return { error: message(e) } as const;
  }
}

export async function saveCompany(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const known = String(form.get("fields") ?? "").split(",");
  const { values, invalid } = parseCompanyForm((k) => form.get(k), known);
  if (invalid.length) return { error: "invalid", invalid, values: typed(form, known) };
  const r = await call(ctx, "res.company", "algharb_save_settings", { values });
  if ("error" in r) return { error: r.error, values: typed(form, known) };
  revalidatePath(`/${ctx.lang}/settings`);
  return { done: true };
}

export async function uploadLogo(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const remove = form.get("remove") === "1";
  let data = "";
  if (!remove) {
    const file = form.get("logo");
    if (!(file instanceof File) || file.size === 0) return { error: "logo_missing" };
    if (file.size > MAX_LOGO) return { error: "logo_size" };
    if (!["image/png", "image/jpeg"].includes(file.type)) return { error: "logo_type" };
    data = Buffer.from(await file.arrayBuffer()).toString("base64");
  }
  const r = await call(ctx, "res.company", "algharb_set_logo", { data });
  if ("error" in r) return { error: r.error };
  revalidatePath(`/${ctx.lang}/settings`);
  return { done: true };
}

export async function inviteUser(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const roles = parseRoles(form.getAll("roles"), String(form.get("available") ?? "").split(","));
  // The teachers' area (with the school): the account is tied to a teacher's record, chosen or made.
  const teacher = form.get("teacher") === "1";
  const teacherId = Number(form.get("teacher_id"));
  const invalid = [...(name ? [] : ["name"]), ...(validEmail(email) ? [] : ["email"]), ...(roles.length || teacher ? [] : ["roles"])];
  const kept = { name, email, roles: roles.join(","), teacher: teacher ? "1" : "", teacher_id: String(form.get("teacher_id") ?? "") };
  if (invalid.length) return { error: "invalid", invalid, values: kept };
  const r = await call(ctx, "res.users", "algharb_invite_user", { name, email, roles: teacher ? [...roles, "teacher"] : roles,
    lang: ctx.lang, link_base: await requestBaseUrl(), teacher_id: teacher && Number.isInteger(teacherId) && teacherId > 0 ? teacherId : null });
  if ("error" in r) return { error: r.error, values: kept };
  revalidatePath(`/${ctx.lang}/settings`);
  const result = r.result as { url: string; emailed: boolean; invite?: SettingsState["invite"] };
  return { url: result.url, emailed: result.emailed, name, invite: result.invite ?? null };
}

async function userId(form: FormData) {
  const id = Number(form.get("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function setRoles(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  const id = await userId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const roles = parseRoles(form.getAll("roles"), String(form.get("available") ?? "").split(","));
  // A teacher may keep no office role (Odoo checks it).
  if (!roles.length && form.get("teacher") !== "1") return { error: "invalid", invalid: ["roles"] };
  const r = await call(ctx, "res.users", "algharb_set_roles", { user_id: id, roles });
  if ("error" in r) return { error: r.error };
  revalidatePath(`/${ctx.lang}/settings`);
  return { done: true };
}

export async function setActive(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  const id = await userId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const r = await call(ctx, "res.users", "algharb_set_active", { user_id: id, active: form.get("active") === "1" });
  if ("error" in r) return { error: r.error };
  revalidatePath(`/${ctx.lang}/settings`);
  return { done: true };
}

export async function newInviteLink(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  const id = await userId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const r = await call(ctx, "res.users", "algharb_invite_link", { user_id: id, lang: ctx.lang, link_base: await requestBaseUrl() });
  if ("error" in r) return { error: r.error };
  const result = r.result as { url: string; emailed: boolean; invite?: SettingsState["invite"] };
  revalidatePath(`/${ctx.lang}/settings`);
  return { url: result.url, emailed: result.emailed, name: String(form.get("name") ?? ""), invite: result.invite ?? null };
}

/** The user's invitation link stops working (the account stays; a new link can be made). */
export async function cancelInviteLink(_p: SettingsState, form: FormData): Promise<SettingsState> {
  const ctx = await context(form);
  const id = await userId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const r = await call(ctx, "res.users", "algharb_invite_cancel", { user_id: id });
  if ("error" in r) return { error: r.error };
  revalidatePath(`/${ctx.lang}/settings`);
  return { done: true };
}
