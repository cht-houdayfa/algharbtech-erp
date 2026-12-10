import { schoolPdf } from "@/lib/school-pdf";

// A family's statement for the school year (see algharb_school_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d+$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/statement/${id}/pdf`, `statement-${id}.pdf`);
}
