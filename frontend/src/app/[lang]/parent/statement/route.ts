import { schoolPdf } from "@/lib/school-pdf";

export async function GET(request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return schoolPdf(request, lang, "/algharb/school/parent/statement/pdf", "statement.pdf");
}
