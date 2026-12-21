import { asUser, langOf } from "../common";
import { fileResponse, type FileData } from "../file-response";

/** Opens a diary file: staff and the class's teachers, or with ?student= a parent of that pupil. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const raw = (await params).id;
  const url = new URL(request.url);
  const student = Number(url.searchParams.get("student") ?? 0);
  if (!/^\d{1,9}$/.test(raw) || !Number.isInteger(student) || student < 0) return new Response("Not found", { status: 404 });
  const lang = langOf(url.searchParams.get("lang"));
  const r = student
    ? await asUser<FileData>("algharb.school.parent", "algharb_parent_diary_download", { student_id: student, file_id: Number(raw) }, lang)
    : await asUser<FileData>("algharb.student", "algharb_school_diary_download", { file_id: Number(raw) }, lang);
  if (!r.ok) {
    if (r.status === 401) return Response.redirect(new URL(`/${lang}/login`, request.url), 303);
    return new Response("Not found", { status: 404 });
  }
  return fileResponse(r.data);
}
