import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// The company's logo, read as the signed-in user (algharb_settings_ma).
export async function GET(_request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLocale(lang) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const logo = await odoo<{ data: string; type: string } | false>(session.key, "res.company", "algharb_logo").catch(() => false as const);
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(logo.data, "base64"), {
    headers: { "Content-Type": logo.type === "jpeg" ? "image/jpeg" : "image/png", "Cache-Control": "private, no-store" },
  });
}
