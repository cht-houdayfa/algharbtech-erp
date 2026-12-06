"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { loginWithOdoo, revokeKey } from "@/lib/auth";
import { clearSession, getSession, saveSession } from "@/lib/session";

export type LoginState = { error?: "invalid" | "mfa" | "unavailable" | "missing"; login?: string };

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const lang = String(form.get("lang") ?? "");
  const user = String(form.get("login") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!isLocale(lang)) return { error: "unavailable" };
  if (!user || !password) return { error: "missing", login: user };

  const result = await loginWithOdoo(user, password);
  if ("error" in result) return { error: result.error, login: user };
  await saveSession(result.session);
  redirect(`/${lang}`);
}

export async function logout(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const session = await getSession();
  if (session) await revokeKey(session).catch(() => undefined); // the key also expires on its own
  await clearSession();
  redirect(`/${isLocale(lang) ? lang : "ar"}/login`);
}
