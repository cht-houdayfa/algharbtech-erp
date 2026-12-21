import { schoolPdf } from "@/lib/school-pdf";

// A school-family contract as issued, in the family's language (see algharb_school_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/contract/${id}/pdf`, `contract-${id}.pdf`);
}
