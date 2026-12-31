import { isLocale } from "@/i18n/config";
import { dbHeader, odooConfigured, odooUrl } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// The employee's documents, streamed from Odoo, which checks whose they are (algharb_requests_ma).
const PATHS = {
  payslip: (id: string) => `/algharb/me/payslip/${id}/pdf`,
  certificate: (id: string) => `/algharb/me/certificate/${id}/pdf`,
  document: (id: string) => `/algharb/me/request/${id}/file`,
  expense: (id: string) => `/algharb/me/expense/${id}/file`,
};

export async function GET(request: Request, { params }: { params: Promise<{ lang: string; kind: string; id: string }> }) {
  const { lang, kind, id } = await params;
  if (!isLocale(lang) || !Object.hasOwn(PATHS, kind) || !/^\d+$/.test(id) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const res = await fetch(odooUrl(PATHS[kind as keyof typeof PATHS](id)), {
    headers: { Authorization: `Bearer ${session.key}`, ...(await dbHeader()) },
    cache: "no-store",
  });
  if (res.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  if (!res.ok || !res.body) return new Response("The document could not be produced.", { status: res.status === 404 || res.status === 403 ? 404 : 502 });
  return new Response(res.body, {
    headers: {
      "Content-Type": res.headers.get("Content-Type") ?? "application/octet-stream",
      "Content-Disposition": res.headers.get("Content-Disposition") ?? "attachment",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
