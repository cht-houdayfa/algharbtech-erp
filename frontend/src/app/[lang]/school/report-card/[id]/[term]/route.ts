import { schoolPdf } from "@/lib/school-pdf";

// A pupil's report card for a term (see algharb_school_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string; term: string }> }) {
  const { lang, id, term } = await params;
  if (!/^\d+$/.test(id) || !/^[12]$/.test(term)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/report-card/${id}/${term}/pdf`, `report-card-${id}-${term}.pdf`);
}
