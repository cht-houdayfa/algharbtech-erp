import { schoolPdf } from "@/lib/school-pdf";

// The printed closing of a day of the cash register (see algharb_school_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/cash-closing/${id}/pdf`, `caisse-${id}.pdf`);
}
