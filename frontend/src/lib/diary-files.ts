// Files of the class diary (exercise sheets, photos of the board): the limits the browser checks before sending,
// the same as Odoo's (algharb_school_ma/models/diary_files.py).

export const DIARY_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const DIARY_FILES_PER_ENTRY = 5;
export const DIARY_FILE_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp", "heic", "heif", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt"];
export const DIARY_FILE_ACCEPT = [...DIARY_FILE_EXTENSIONS.map((e) => `.${e}`), "image/*", "application/pdf"].join(",");

/** Why a file can't be sent, or null when it can. */
export function diaryFileProblem(file: { name: string; size: number }): "type" | "size" | "empty" | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!file.name.includes(".") || !DIARY_FILE_EXTENSIONS.includes(ext)) return "type";
  if (file.size === 0) return "empty";
  if (file.size > DIARY_FILE_MAX_BYTES) return "size";
  return null;
}

/** "1.2 MB" / "340 KB", in the reader's digits. */
export function fileSize(bytes: number, locale: string) {
  const mb = bytes / (1024 * 1024);
  const n = new Intl.NumberFormat(locale === "ar" ? "ar-MA" : locale, { maximumFractionDigits: 1 });
  return mb >= 1 ? `${n.format(mb)} MB` : `${n.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/** Where a diary file is opened: staff and teachers, or a parent (for one of their children). */
export function diaryFileHref(id: number, student?: number) {
  return `/api/diary-file/${id}${student ? `?student=${student}` : ""}`;
}

/** Where a notice's file is opened: staff and teachers, or (parent) a family the notice reaches. */
export function announcementFileHref(id: number, parent?: boolean) {
  return `/api/announcement-file/${id}${parent ? "?parent=1" : ""}`;
}
