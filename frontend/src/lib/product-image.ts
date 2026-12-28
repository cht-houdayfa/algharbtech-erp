import type { Locale } from "@/i18n/config";

/** The address of a product's picture; `version` changes with the picture. */
export function productImage(locale: Locale, id: number, version: number, size: 256 | 1024 = 256): string {
  return `/${locale}/inventory/${id}/image?size=${size}&v=${version}`;
}
