import { schoolPdf } from "@/lib/school-pdf";

export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string; term: string }> }) {
  const { lang, id, term } = await params;
  if (!/^\d{1,9}$/.test(id) || !["1", "2"].includes(term)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/parent/report-card/${id}/${term}/pdf`, `report-card-${id}-${term}.pdf`);
}
