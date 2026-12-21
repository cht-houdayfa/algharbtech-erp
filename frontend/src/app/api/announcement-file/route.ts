import { DIARY_FILE_MAX_BYTES, diaryFileProblem } from "@/lib/diary-files";
import type { DiaryFile } from "@/lib/school";
import { asUser, json, langOf, sameOrigin } from "../diary-file/common";

/** Adds one file to a notice (its author, or the director). Form: announcement, lang, file.
 * With send=1 and no file: the files are all sent, email the notice if it was held for them. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > DIARY_FILE_MAX_BYTES + 64 * 1024) return json({ error: "size" }, 413);
  const form = await request.formData().catch(() => null);
  const notice = Number(form?.get("announcement"));
  if (!form || !Number.isInteger(notice) || notice <= 0) return json({ error: "invalid" }, 400);
  const lang = langOf(form.get("lang"));
  if (form.get("send") === "1") {
    // The link in the email is the one saved when the notice was posted.
    const r = await asUser<unknown>("algharb.student", "algharb_school_announcement_send", { announcement_id: notice }, lang);
    return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
  }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "invalid" }, 400);
  const problem = diaryFileProblem(file);
  if (problem) return json({ error: problem }, 400);
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const r = await asUser<{ file: DiaryFile }>("algharb.student", "algharb_school_announcement_attach",
    { announcement_id: notice, name: file.name, data_b64: data }, lang);
  return r.ok ? json(r.data) : json({ error: r.error }, r.status);
}

/** Removes a file: ?id=&lang= (the notice's author, or the director). */
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return json({ error: "invalid" }, 400);
  const r = await asUser<boolean>("algharb.student", "algharb_school_announcement_detach", { file_id: id }, langOf(url.searchParams.get("lang")));
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
}
