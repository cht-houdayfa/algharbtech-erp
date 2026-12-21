import { asUser, langOf } from "../../diary-file/common";
import { fileResponse, type FileData } from "../../diary-file/file-response";

/** Opens a notice's file: staff and teachers, or with ?parent=1 a family the notice reaches. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const raw = (await params).id;
  const url = new URL(request.url);
  if (!/^\d{1,9}$/.test(raw)) return new Response("Not found", { status: 404 });
  const lang = langOf(url.searchParams.get("lang"));
  const r = url.searchParams.get("parent") === "1"
    ? await asUser<FileData>("algharb.school.parent", "algharb_parent_announcement_download", { file_id: Number(raw) }, lang)
    : await asUser<FileData>("algharb.student", "algharb_school_announcement_download", { file_id: Number(raw) }, lang);
  if (!r.ok) {
    if (r.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
    return new Response("Not found", { status: 404 });
  }
  return fileResponse(r.data);
}
