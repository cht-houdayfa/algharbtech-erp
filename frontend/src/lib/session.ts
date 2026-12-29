import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";

// The user's short-lived Odoo API key lives only in this encrypted, httpOnly cookie.
export const SESSION_COOKIE = "algharb_session";

export type Session = { key: string; keyId: number; uid: number; name: string; company?: string; expires: string; portal?: boolean; area?: "teacher" | "crew" | "clock" | "me" };

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters).");
  return createHash("sha256").update(secret).digest();
}

export function seal(value: { expires: string } & Record<string, unknown>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal<T extends { expires: string } = Session>(value: string): T | null {
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const json = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const data = JSON.parse(json) as T;
    return new Date(data.expires) > new Date() ? data : null;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  await connection(); // the expiry check reads the clock: request time only
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return value ? unseal<Session>(value) : null;
}

/** The crew app on a phone sends its sealed session as a Bearer token instead of a cookie (it is not a browser). */
export function bearerSession(request: Request): Session | null {
  const auth = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,4096})$/.exec(auth);
  return match ? unseal<Session>(match[1]) : null;
}

export async function requireSession(locale: Locale): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  return session;
}

export async function saveSession(session: Session) {
  (await cookies()).set(SESSION_COOKIE, seal(session), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(session.expires),
  });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

// Between the password and the two-factor code: the half-open Odoo session, for 5 minutes.
const PENDING_COOKIE = "algharb_pending";
export type PendingLogin = { odooCookie: string; login: string; expires: string };

export async function savePending(odooCookie: string, login: string) {
  const expires = new Date(Date.now() + 5 * 60 * 1000);
  (await cookies()).set(PENDING_COOKIE, seal({ odooCookie, login, expires: expires.toISOString() }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires,
  });
}

export async function takePending(): Promise<PendingLogin | null> {
  const value = (await cookies()).get(PENDING_COOKIE)?.value;
  return value ? unseal<PendingLogin>(value) : null;
}

export async function clearPending() {
  (await cookies()).delete(PENDING_COOKIE);
}
