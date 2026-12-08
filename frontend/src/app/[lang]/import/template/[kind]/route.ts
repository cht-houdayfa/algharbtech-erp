import { isLocale } from "@/i18n/config";
import { getDictionaryFor } from "@/i18n/dictionaries";
import { isTemplateKind, templateCsv } from "@/lib/import-template";

// The empty template to fill in Excel, with column names in the page's language.
export async function GET(_request: Request, { params }: { params: Promise<{ lang: string; kind: string }> }) {
  const { lang, kind } = await params;
  if (!isLocale(lang) || !isTemplateKind(kind)) return new Response("Not found", { status: 404 });
  const dict = await getDictionaryFor(lang);
  return new Response(templateCsv(dict.import.columns[kind]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}-${lang}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
