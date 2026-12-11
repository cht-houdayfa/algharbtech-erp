import { isLocale } from "@/i18n/config";
import { getDictionaryFor } from "@/i18n/dictionaries";
import { isSchoolImportKind } from "@/lib/import-template";
import { OdooError, odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// The Excel template of a school list, built by Odoo as the signed-in user: headers and notes in the page's
// language, drop-downs of the school's own classes, levels, subjects, teachers and rooms.
export async function GET(request: Request, { params }: { params: Promise<{ lang: string; kind: string }> }) {
  const { lang, kind } = await params;
  if (!isLocale(lang) || !isSchoolImportKind(kind) || !odooConfigured()) return new Response("Not found", { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
  const dict = await getDictionaryFor(lang);
  const t = dict.import;
  const k = dict.school.import;
  let file: { filename: string; data: string };
  try {
    file = await odoo<{ filename: string; data: string }>(session.key, "algharb.student", "algharb_school_import_template", {
      kind, lang, columns: t.columns[kind], help_texts: t.columnHelp[kind],
      titles: { data: k.tabs[kind], help: k.template.help, column: k.template.column, required: k.template.required },
    }, lang);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
    return new Response("The template could not be produced.", { status: e instanceof OdooError && e.status === 403 ? 403 : 502 });
  }
  return new Response(Buffer.from(file.data, "base64"), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file.filename.replace(/[^\w.-]/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
