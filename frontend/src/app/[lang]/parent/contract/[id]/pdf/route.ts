import { schoolPdf } from "@/lib/school-pdf";

// One of the family's school-family contracts, as issued (see algharb_school_portal_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/parent/contract/${id}/pdf`, `contract-${id}.pdf`);
}
