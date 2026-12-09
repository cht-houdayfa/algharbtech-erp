import { isLocale } from "@/i18n/config";
import { dbHeader, odooConfigured, odooLang, odooUrl } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// Streams the payment delays declaration bills as CSV from Odoo, as the signed-in user and in the screen's language (see algharb_payment_delays_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!isLocale(lang) || !/^\d+$/.test(id) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const res = await fetch(odooUrl(`/algharb/payment-delays/${id}/csv?lang=${odooLang[lang]}`), {
    headers: { Authorization: `Bearer ${session.key}`, ...(await dbHeader()) },
    cache: "no-store",
  });
  if (res.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  if (!res.ok || !res.body) return new Response("The file could not be produced.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? `attachment; filename="delais-paiement-${id}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
