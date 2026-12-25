import { schoolPdf } from "@/lib/school-pdf";

// An outside teacher's fee statement for a month (see algharb_school_hr_ma).
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return new Response("Not found", { status: 404 });
  return schoolPdf(request, lang, `/algharb/school/hours/${id}/pdf`, `teaching-fees-${id}.pdf`);
}
