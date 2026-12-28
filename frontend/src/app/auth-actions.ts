"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { loginWithOdoo, revokeKey, verifyTotp, type LoginResult } from "@/lib/auth";
import { requestOrigin } from "@/lib/client-ip";
import { lockedFor, recordFailure, recordSuccess } from "@/lib/rate-limit";
import { clearPending, clearSession, getSession, savePending, saveSession, takePending } from "@/lib/session";

/** Where a user lands after login: the bus crew, employees who only clock in, the parents, the teachers or the staff's dashboard. */
function homeOf(session: { portal?: boolean; area?: "teacher" | "crew" | "clock" | "me" }, lang: string) {
  if (session.area === "crew") return `/${lang}/crew`;
  if (session.area === "clock") return `/${lang}/clock`;
  if (session.area === "me") return `/${lang}/me`;
  if (session.portal) return `/${lang}/parent`;
  return session.area === "teacher" ? `/${lang}/teacher` : `/${lang}`;
}

export type LoginError = "invalid" | "invalidCode" | "unavailable" | "missing" | "locked" | "expired";
export type LoginState = { error?: LoginError; login?: string; step?: "password" | "totp"; minutes?: number };

async function finish(result: LoginResult, login: string, ip: string | null, lang: string, step: LoginState["step"]): Promise<LoginState> {
  if ("session" in result) {
    recordSuccess(login);
    await clearPending();
    await saveSession(result.session);
    redirect(homeOf(result.session, lang));
  }
  if ("totp" in result) {
    await savePending(result.totp.odooCookie, login);
    return { step: "totp", login };
  }
  if (result.error === "invalid") recordFailure(login, ip);
  return { error: result.error === "invalid" && step === "totp" ? "invalidCode" : result.error, login, step };
}

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "unavailable" };
  const origin = await requestOrigin();

  if (form.get("step") === "totp") {
    const pending = await takePending();
    if (!pending) return { error: "expired" };
    const wait = lockedFor(pending.login, origin.ip);
    if (wait) return { error: "locked", minutes: wait, login: pending.login, step: "totp" };
    const code = String(form.get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return { error: "invalidCode", login: pending.login, step: "totp" };
    return finish(await verifyTotp(pending.odooCookie, code, origin), pending.login, origin.ip, lang, "totp");
  }

  const user = String(form.get("login") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!user || !password) return { error: "missing", login: user };
  const wait = lockedFor(user, origin.ip);
  if (wait) return { error: "locked", minutes: wait, login: user };
  return finish(await loginWithOdoo(user, password, origin), user, origin.ip, lang, "password");
}

export async function logout(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const session = await getSession();
  if (session) await revokeKey(session).catch(() => undefined); // the key also expires on its own
  await clearSession();
  redirect(`/${isLocale(lang) ? lang : "ar"}/login?out=1`);
}
