import { isLocale, localeMeta } from "@/i18n/config";
import { getDictionaryFor } from "@/i18n/dictionaries";

// The installable app's manifest, one per language: name, direction and start page in the user's language. The start
// page sends each user to their own area (staff, teacher, parent, bus crew).
export async function GET(_request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLocale(lang)) return new Response("Not found", { status: 404 });
  const t = (await getDictionaryFor(lang)).pwa;
  const manifest = {
    id: "/",
    name: t.name,
    short_name: t.shortName,
    description: t.description,
    lang,
    dir: localeMeta[lang].dir,
    start_url: `/${lang}?source=app`,
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f7f5f0",
    theme_color: "#0f5a44",
    categories: ["business", "education", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
