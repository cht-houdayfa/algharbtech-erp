import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";

// The user's short-lived Odoo API key lives only in this encrypted, httpOnly cookie.
export const SESSION_COOKIE = "algharb_session";

export type Session = { key: string; keyId: number; uid: number; name: string; expires: string };

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters).");
  return createHash("sha256").update(secret).digest();
}

export function seal(session: Session): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal(value: string): Session | null {
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const json = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const session = JSON.parse(json) as Session;
    return new Date(session.expires) > new Date() ? session : null;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  await connection(); // the expiry check reads the clock: request time only
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return value ? unseal(value) : null;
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
