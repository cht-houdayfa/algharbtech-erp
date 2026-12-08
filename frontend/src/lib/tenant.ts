import "server-only";
import { headers } from "next/headers";
import { tenantFromHost, tenantUrl } from "./tenant-host";

// Which Odoo database a request belongs to.
// - Single company (default): ODOO_DB, or Odoo's only database.
// - TENANT_MODE=subdomain with ROOT_DOMAIN=algharb.ma: each company has its own address,
//   souk-pro.algharb.ma -> database "souk-pro". Odoo must run with --proxy-mode and
//   dbfilter ^%d$, so a database is only ever reached through its own sub-domain.

export function tenantMode() {
  return process.env.TENANT_MODE === "subdomain" && Boolean(process.env.ROOT_DOMAIN);
}

const root = () => process.env.ROOT_DOMAIN ?? "";
const rootHostname = () => root().replace(/:\d+$/, "");

// Next.js itself sets x-forwarded-host to the visitor's host (some internal renders, such as the
// page after a server action's redirect, see "localhost" in host). A forged value only points the
// request at another company's database, where the visitor's key is not valid.
async function requestHost() {
  const h = await headers();
  return h.get("x-forwarded-host") ?? h.get("host");
}

/** The database of this request: the sub-domain's company, or ODOO_DB. null on the root domain. */
export async function currentDb(): Promise<string | null> {
  if (!tenantMode()) return process.env.ODOO_DB || null;
  return tenantFromHost(await requestHost(), root());
}

/** True on the main site (algharb.ma) in multi-company mode: no company is chosen yet. */
export async function onRootDomain() {
  return tenantMode() && !(await currentDb());
}

/** Headers that route a stateless (Bearer) call to a database through Odoo's dbfilter. */
export function routeHeaders(db: string | null, { stateless = true } = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (db && stateless) out["X-Odoo-Database"] = db;
  if (db && tenantMode()) out["X-Forwarded-Host"] = `${db}.${rootHostname()}`;
  return out;
}

export function companyUrl(slug: string, path = "/") {
  // https in production; TENANT_PROTOCOL=http only for local testing (souk-pro.localhost:3100).
  const proto = process.env.TENANT_PROTOCOL === "http" ? "http" : "https";
  return tenantUrl(slug, root(), proto, path);
}

/** "https://souk-pro.algharb.ma": where this request came in, for return addresses. */
export async function requestBaseUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = process.env.TENANT_PROTOCOL === "http" ? "http" : (h.get("x-forwarded-proto") ?? "https").split(",")[0].trim();
  return `${proto}://${host}`;
}
