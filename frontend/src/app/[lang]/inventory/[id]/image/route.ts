import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// A product's picture, read as the signed-in user (algharb_stock_ma). Its address carries a version (?v=), so the
// person's own browser may keep it.
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!isLocale(lang) || !/^[1-9]\d{0,9}$/.test(id) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const size = new URL(request.url).searchParams.get("size") === "1024" ? 1024 : 256;
  const image = await odoo<{ data: string; type: string } | false>(session.key, "product.product", "algharb_image", { ids: [Number(id)], size }).catch(() => false as const);
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(image.data, "base64"), {
    headers: { "Content-Type": image.type === "png" ? "image/png" : "image/jpeg", "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" },
  });
}
