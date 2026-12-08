// Pure helpers for "one company = one sub-domain = one Odoo database" (unit-tested).

// Same rule as the control database (algharb_saas_ma/lib/ma_saas.py): a DNS label.
export const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

const hostname = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/** "souk-pro.algharb.ma" with root "algharb.ma" -> "souk-pro"; the root domain itself or "www" -> null. */
export function tenantFromHost(host: string | null | undefined, root: string): string | null {
  if (!host) return null;
  const h = hostname(host);
  const r = hostname(root);
  if (!h.endsWith(`.${r}`)) return null;
  const label = h.slice(0, -r.length - 1);
  if (label.includes(".") || label === "www" || !SLUG.test(label)) return null;
  return label;
}

/** The company's own address: "https://souk-pro.algharb.ma/fr/login" (root may carry a port in dev). */
export function tenantUrl(slug: string, root: string, proto: string, path = "/") {
  return `${proto}://${slug}.${root.trim().toLowerCase()}${path}`;
}

/** "Souk Pro SARL" -> "souk-pro" (mirrors suggest_slug on the server; Arabic-only names give ""). */
export function suggestSlug(name: string) {
  const ascii = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, "").toLowerCase();
  return ascii
    .replace(/\b(sarl au|sarlau|sarl|sas|sa|ste|societe)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");
}
