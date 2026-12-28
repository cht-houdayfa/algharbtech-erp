// Pictures taken with a phone weigh several megabytes: they are made small on the phone, before being sent.

export const PHOTO_SIDE = 1024;

/** The size of a picture once its longest side is at most `max`. */
export function fitInside(width: number, height: number, max = PHOTO_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The base64 JPEG in a data URL; null for anything else. */
export function jpegData(dataUrl: string): string | null {
  return /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl)?.[1] ?? null;
}

/** The chosen picture as a small upright JPEG (data URL), redrawn, so without the place and time phones write in it. */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { width, height } = fitInside(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#fff"; // JPEG has no transparency
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const small = canvas.toDataURL("image/jpeg", 0.82);
    if (!jpegData(small)) throw new Error("not encoded");
    return small;
  } finally {
    URL.revokeObjectURL(url);
  }
}
