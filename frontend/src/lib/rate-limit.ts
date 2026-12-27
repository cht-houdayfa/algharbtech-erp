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

// Signups create a whole database: a few per visitor and hour, and a ceiling for everyone
// together (without TRUST_PROXY the visitor's address is unknown and only the ceiling applies).
export const SIGNUP_LIMITS = { ip: 3, all: 30, windowMs: 60 * 60 * 1000 } as const;
const signups = new Map<string, number[]>();

/** Reserves a signup slot; false when the limit is reached. */
export function takeSignupSlot(ip: string | null, now = Date.now()): boolean {
  const slots = [["all", SIGNUP_LIMITS.all], ...(ip ? [[`ip:${ip}`, SIGNUP_LIMITS.ip] as const] : [])] as const;
  const lists = slots.map(([key]) => (signups.get(key) ?? []).filter((t) => now - t < SIGNUP_LIMITS.windowMs));
  if (slots.some(([, limit], i) => lists[i].length >= limit)) return false;
  slots.forEach(([key], i) => signups.set(key, [...lists[i], now]));
  return true;
}

export function resetSignupLimits() {
  signups.clear();
}

// Payment links emailed from a suspended company's sign-in page: 2 per company and hour.
const payLinks = new Map<string, number[]>();

export function takePayLinkSlot(db: string, now = Date.now(), limit = 2, windowMs = 60 * 60 * 1000): boolean {
  const list = (payLinks.get(db) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) return false;
  payLinks.set(db, [...list, now]);
  return true;
}

// Public school admission forms: a few applications per visitor and hour (siblings), and a ceiling per
// school database, so a robot cannot flood the office's list.
export const ADMISSION_LIMITS = { ip: 5, school: 60, windowMs: 60 * 60 * 1000 } as const;
const admissions = new Map<string, number[]>();

/** Reserves an application slot for a school (database) and visitor; false when the limit is reached. */
export function takeAdmissionSlot(school: string, ip: string | null, now = Date.now()): boolean {
  const slots = [[`school:${school}`, ADMISSION_LIMITS.school], ...(ip ? [[`ip:${ip}`, ADMISSION_LIMITS.ip] as const] : [])] as const;
  const lists = slots.map(([key]) => (admissions.get(key) ?? []).filter((t) => now - t < ADMISSION_LIMITS.windowMs));
  if (slots.some(([, limit], i) => lists[i].length >= limit)) return false;
  slots.forEach(([key], i) => admissions.set(key, [...lists[i], now]));
  return true;
}

export function resetAdmissionLimits() {
  admissions.clear();
}

// Bus crew: a phone sends a position every 15 s and a few marks; far more than that is a script or a stolen session.
export const BUS_LIMITS = { user: 40, windowMs: 60 * 1000 } as const;
const busCalls = new Map<number, number[]>();

/** Reserves one call of a signed-in crew member; false when over the limit. */
export function takeBusSlot(uid: number, now = Date.now()): boolean {
  const list = (busCalls.get(uid) ?? []).filter((t) => now - t < BUS_LIMITS.windowMs);
  if (list.length >= BUS_LIMITS.user) return false;
  busCalls.set(uid, [...list, now]);
  if (busCalls.size > 5000) for (const [key, calls] of busCalls) if (!calls.some((t) => now - t < BUS_LIMITS.windowMs)) busCalls.delete(key);
  return true;
}

export function resetBusLimits() {
  busCalls.clear();
}

// Open Food Facts allows 15 products a minute from one address: ours, for everyone together.
export const LOOKUP_LIMITS = { all: 14, windowMs: 60 * 1000 } as const;
let lookups: number[] = [];

/** Reserves one question to the product database; false when over its limit. */
export function takeLookupSlot(now = Date.now()): boolean {
  lookups = lookups.filter((t) => now - t < LOOKUP_LIMITS.windowMs);
  if (lookups.length >= LOOKUP_LIMITS.all) return false;
  lookups.push(now);
  return true;
}
