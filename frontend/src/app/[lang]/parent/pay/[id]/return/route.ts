import { isLocale } from "@/i18n/config";

// CMI sends the payer back here (POST or GET) after its card page. What it posts is not trusted: the
// signed server-to-server callback records the payment. We only show the right note on the account page.
async function back(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!isLocale(lang) || !/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  const result = new URL(request.url).searchParams.get("r") === "ok" ? "ok" : "fail";
  return new Response(null, { status: 303, headers: { Location: `/${lang}/parent/account?card=${result}&invoice=${id}` } });
}

export const GET = back;
export const POST = back;
