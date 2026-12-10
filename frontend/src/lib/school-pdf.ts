import "server-only";
import { isLocale } from "@/i18n/config";
import { dbHeader, odooConfigured, odooUrl } from "./odoo";
import { getSession } from "./session";

/** Streams a school PDF from Odoo, rendered as the signed-in user. `?doc=ar|fr|en` picks the document's
 * language; without it, the family's own language is used. */
export async function schoolPdf(request: Request, lang: string, path: string, fallbackName: string) {
  if (!isLocale(lang) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const doc = new URL(request.url).searchParams.get("doc");
  const query = doc && isLocale(doc) ? `?lang=${doc}` : "";
  const res = await fetch(odooUrl(`${path}${query}`), {
    headers: { Authorization: `Bearer ${session.key}`, ...(await dbHeader()) },
    cache: "no-store",
  });
  if (res.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  if (!res.ok || !res.body) return new Response("The PDF could not be produced.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? `attachment; filename="${fallbackName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
