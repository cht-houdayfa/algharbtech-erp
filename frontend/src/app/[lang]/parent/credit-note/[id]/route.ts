import { schoolPdf } from "@/lib/school-pdf";

export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/parent/credit-note/${id}/pdf`, `credit-note-${id}.pdf`);
}
