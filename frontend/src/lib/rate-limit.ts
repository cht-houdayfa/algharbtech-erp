import "server-only";

// Failed-login limiter in front of Odoo. Odoo's own cooldown is per IP only; this one
// also limits per account, so spreading guesses over many IPs does not help.
// In memory: one Next.js instance. Several instances need a shared store (e.g. Redis).

const WINDOW_MS = 15 * 60 * 1000;
export const LIMITS = { account: 5, ip: 20 } as const;

const failures = new Map<string, number[]>();

function recent(key: string, now: number) {
  const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

const keys = (login: string, ip: string | null) =>
  [[`account:${login.toLowerCase()}`, LIMITS.account], ...(ip ? [[`ip:${ip}`, LIMITS.ip] as const] : [])] as const;

/** Minutes to wait before another attempt, or 0 when allowed. */
export function lockedFor(login: string, ip: string | null, now = Date.now()): number {
  let wait = 0;
  for (const [key, limit] of keys(login, ip)) {
    const list = recent(key, now);
    if (list.length >= limit) wait = Math.max(wait, list[list.length - limit] + WINDOW_MS - now);
  }
  return Math.ceil(wait / 60000);
}

export function recordFailure(login: string, ip: string | null, now = Date.now()) {
  for (const [key] of keys(login, ip)) failures.set(key, [...recent(key, now), now]);
}

export function recordSuccess(login: string) {
  failures.delete(`account:${login.toLowerCase()}`);
}

export function resetRateLimits() {
  failures.clear();
}
