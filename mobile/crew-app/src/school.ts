// The school's address: what the crew member types (its name, its domain or a full link) -> the site's origin.

/** The domain under which every school has its address (alamal -> https://alamal.<root>). Set at build time. */
declare const ROOT_DOMAIN: string | undefined;
export const rootDomain = (): string => (typeof ROOT_DOMAIN === "string" && ROOT_DOMAIN ? ROOT_DOMAIN : "algharb.ma");

const DEV_HOSTS = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The origin to call (https only, except a development server on this computer), or null when not an address. */
export function schoolOrigin(input: string, root = rootDomain()): string | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  if (LABEL.test(text)) return `https://${text}.${root}`;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === "http:" && DEV_HOSTS.test(url.host)) return url.origin;
  if (url.protocol !== "https:" || !url.hostname.includes(".")) return null;
  if (!url.hostname.split(".").every((part) => LABEL.test(part))) return null;
  return url.origin;
}

/** How the address is shown back (the school's name when it is one of ours). */
export function schoolLabel(origin: string, root = rootDomain()): string {
  const host = new URL(origin).host;
  return host.endsWith(`.${root}`) ? host.slice(0, -root.length - 1) : host;
}
