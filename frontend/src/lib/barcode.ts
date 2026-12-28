// Pure helpers for the camera barcode reader (tested without a camera).

/** The codes a product may be saved under for what was read: a 12-digit UPC-A and the same with a leading 0 are one article. */
export function barcodeVariants(code: string): string[] {
  if (/^0\d{12}$/.test(code)) return [code, code.slice(1)];
  if (/^\d{12}$/.test(code)) return [code, `0${code}`];
  return [code];
}

/**
 * Lets a code through once per showing: the camera sees the same article many times a second. It counts again
 * once it has been out of sight for a while, so two of the same article are scanned by showing each of them.
 */
export function onceShown(awayMs = 900): (code: string | null, now: number) => boolean {
  const seen = new Map<string, number>();
  return (code, now) => {
    for (const [c, at] of seen) if (now - at > awayMs) seen.delete(c);
    if (code === null) return false;
    const isNew = !seen.has(code);
    seen.set(code, now);
    return isNew;
  };
}

/** Whether a code is one makers print (with a correct check digit), so it can be looked up outside the shop: not a shop's own label. */
export function isPublicBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12,13})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const sum = digits.slice(0, -1).reverse().reduce((total, d, i) => total + d * (i % 2 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== digits.at(-1)) return false;
  // Numbers left to shops for their own labels and articles they weigh.
  return code.length === 8 ? !/^[02]/.test(code) : !/^(2|02|04)/.test(code.padStart(13, "0"));
}
