import { isLocale } from "@/i18n/config";

// CMI sends the payer back here (POST, sometimes GET) after the card page. What it posts is not
// trusted: the signed server-to-server callback records the payment. We only show the right note.
async function back(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (!isLocale(lang) || !/^\d+$/.test(id) || !/^[\w-]{8,80}$/.test(token)) return new Response("Not found", { status: 404 });
  const result = url.searchParams.get("r") === "ok" ? "ok" : "fail";
  return new Response(null, {
    status: 303,
    headers: { Location: `/${lang}/pay/${id}?token=${encodeURIComponent(token)}&result=${result}` },
  });
}

export const GET = back;
export const POST = back;
