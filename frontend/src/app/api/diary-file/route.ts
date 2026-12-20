import { DIARY_FILE_MAX_BYTES, diaryFileProblem } from "@/lib/diary-files";
import type { DiaryFile } from "@/lib/school";
import { asUser, json, langOf, sameOrigin } from "./common";

/** Adds one file to a diary entry (teacher of the subject, or office staff). Form: entry, lang, file. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > DIARY_FILE_MAX_BYTES + 64 * 1024) return json({ error: "size" }, 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const entry = Number(form?.get("entry"));
  if (!form || !(file instanceof File) || !Number.isInteger(entry) || entry <= 0) return json({ error: "invalid" }, 400);
  const problem = diaryFileProblem(file);
  if (problem) return json({ error: problem }, 400);
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const r = await asUser<{ file: DiaryFile }>("algharb.student", "algharb_school_diary_attach",
    { entry_id: entry, name: file.name, data_b64: data }, langOf(form.get("lang")));
  return r.ok ? json(r.data) : json({ error: r.error }, r.status);
}

/** Removes a file: ?id=&lang= (the person who added it, or office staff). */
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return json({ error: "invalid" }, 400);
  const r = await asUser<boolean>("algharb.student", "algharb_school_diary_detach", { file_id: id }, langOf(url.searchParams.get("lang")));
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
}
