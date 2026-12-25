import { isLocale } from "@/i18n/config";
import { dbHeader, odooConfigured, odooUrl } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// Streams the invoice PDF from Odoo, rendered as the signed-in user (see algharb_l10n_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!isLocale(lang) || !/^\d+$/.test(id) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const doc = new URL(request.url).searchParams.get("doc");
  const res = await fetch(odooUrl(`/algharb/invoice/${id}/pdf${doc && isLocale(doc) ? `?lang=${doc}` : ""}`), {
    headers: { Authorization: `Bearer ${session.key}`, ...(await dbHeader()) },
    cache: "no-store",
  });
  if (res.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  if (!res.ok || !res.body) return new Response("The PDF could not be produced.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? `attachment; filename="invoice-${id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
