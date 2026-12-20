import { asUser, langOf } from "../common";

type FileData = { name: string; mimetype: string; data: string };
// Opened in the browser (a phone shows them at once); anything else is downloaded.
const INLINE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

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
  const { name, mimetype, data } = r.data;
  const type = mimetype || "application/octet-stream";
  const disposition = INLINE.has(type) ? "inline" : "attachment";
  return new Response(Buffer.from(data, "base64"), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // A PDF needs the browser's own viewer, which a sandbox would block; everything else runs nothing.
      ...(type === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
