import "server-only";

export type FileData = { name: string; mimetype: string; data: string };
// Opened in the browser (a phone shows them at once); anything else is downloaded.
const INLINE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/** A school file (diary or notice) as the browser gets it: never cached, never run. */
export function fileResponse({ name, mimetype, data }: FileData) {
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
