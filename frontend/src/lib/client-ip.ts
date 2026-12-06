import "server-only";
import { headers } from "next/headers";
import type { Origin } from "./auth";

/**
 * The visitor's address, set by the reverse proxy in front of Next.js.
 * Only trusted when TRUST_PROXY=1: otherwise anyone could send a fake X-Forwarded-For.
 * We take the last entry, the one our own proxy appended.
 */
export async function requestOrigin(): Promise<Origin> {
  const h = await headers();
  const trust = process.env.TRUST_PROXY === "1";
  const xff = trust ? h.get("x-forwarded-for") : null;
  const ip = xff ? xff.split(",").at(-1)!.trim() : trust ? h.get("x-real-ip") : null;
  return {
    ip: ip || null,
    host: h.get("x-forwarded-host") ?? h.get("host"),
    proto: (trust && h.get("x-forwarded-proto")) || "https",
  };
}
