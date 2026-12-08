import { isLocale } from "@/i18n/config";
import { dbHeader, odooConfigured, odooUrl } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// Streams the generated SIMPL-IR annual salaries XML from Odoo, as the signed-in user (see algharb_payroll_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!isLocale(lang) || !/^\d+$/.test(id) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const res = await fetch(odooUrl(`/algharb/declaration/ir/${id}/file`), {
    headers: { Authorization: `Bearer ${session.key}`, ...(await dbHeader()) },
    cache: "no-store",
  });
  if (res.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  if (!res.ok || !res.body) return new Response("The file is not available.", { status: res.status === 404 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": "application/xml",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? `attachment; filename="TraitementEtSalaire-${id}.xml"`,
      "Cache-Control": "private, no-store",
    },
  });
}
