// Calls to the school's site. In the app, Capacitor sends them natively (no browser cross-origin limits), with the
// sealed session as a Bearer token.
import type { Mark } from "./types";

export type Reply<T> = { ok: true; result: T } | { ok: false; error: string; message?: string; minutes?: number };

type Failure = { ok: false; error: string; message?: string; minutes?: number };

async function post<T>(url: string, body: object, token?: string | null): Promise<T | Failure> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "offline" };
  }
  if (res.status === 401) return { ok: false, error: "session" };
  try {
    return (await res.json()) as T;
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

export type LoginReply =
  | { ok: true; token: string; name: string; company: string; expires: string }
  | { ok: false; step?: "totp"; pending?: string; error?: string; minutes?: number };

export const login = (base: string, login: string, password: string) =>
  post<LoginReply>(`${base}/api/crew-app`, { action: "login", login, password });
export const verifyCode = (base: string, pending: string, code: string) =>
  post<LoginReply>(`${base}/api/crew-app`, { action: "totp", pending, code });
export const logout = (base: string, token: string) => post<{ ok: boolean }>(`${base}/api/crew-app`, { action: "logout" }, token);

export type BusOp =
  | { op: "info" }
  | { op: "start"; trip_id: number }
  | { op: "finish"; run_id: number }
  | { op: "mark"; run_id: number; student_id: number; mark: Mark | null; at?: number }
  | { op: "drop_all"; run_id: number; at: number }
  | { op: "stop_here"; run_id: number; stop_id: number; lat: number; lon: number; accuracy: number | null };

export const bus = <T>(base: string, token: string, lang: string, body: BusOp) =>
  post<Reply<T>>(`${base}/api/bus`, { ...body, lang }, token);
