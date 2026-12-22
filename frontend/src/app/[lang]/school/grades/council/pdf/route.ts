import { schoolPdf } from "@/lib/school-pdf";

// The minutes of a class council (see algharb_school_ma): ?class=<id>&term=1|2&doc=ar|fr|en.
export async function GET(request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const q = new URL(request.url).searchParams;
  const cls = q.get("class") ?? "";
  const term = q.get("term") ?? "";
  if (!/^\d{1,9}$/.test(cls) || !["1", "2"].includes(term)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/council/${cls}/${term}/pdf`, `council-${cls}-${term}.pdf`);
}
