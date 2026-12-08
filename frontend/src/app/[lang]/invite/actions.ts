"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { invitePost } from "@/lib/settings";

export type InviteState = { error?: "short" | "mismatch" | "invalid" | "unavailable" };

export async function acceptInvite(_p: InviteState, form: FormData): Promise<InviteState> {
  const lang = String(form.get("lang") ?? "");
  const token = String(form.get("token") ?? "").slice(0, 1000);
  const password = String(form.get("password") ?? "");
  if (!isLocale(lang) || !token) return { error: "invalid" };
  if (password.length < 8 || password.length > 200) return { error: "short" };
  if (password !== String(form.get("confirm") ?? "")) return { error: "mismatch" };
  const result = await invitePost<{ ok: boolean; error?: string; login?: string }>("/algharb/invite/accept", { token, password });
  if (!result) return { error: "unavailable" };
  if (!result.ok) return { error: result.error === "short" ? "short" : "invalid" };
  redirect(`/${lang}/login?invited=1&login=${encodeURIComponent(result.login ?? "")}`);
}
