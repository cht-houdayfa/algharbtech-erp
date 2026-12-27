// What a public product database says about a barcode, turned into the name of a product (pure, tested).

/** `name` is empty when the product is listed without one; `photo` is the address of its front picture, or empty. */
export type ProductFacts = { name: string; photo: string; source: string; site: string };

// Four sister databases (food, cosmetics, pet food, everything else): one sends to the others.
const SITES: Record<string, string> = {
  "world.openfoodfacts.org": "Open Food Facts", "world.openbeautyfacts.org": "Open Beauty Facts",
  "world.openpetfoodfacts.org": "Open Pet Food Facts", "world.openproductsfacts.org": "Open Products Facts",
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[\s.,'’-]/g, "");

/** The address of a picture, only when it is one of these databases' own. */
export function factsPhoto(url: unknown): string {
  return typeof url === "string" && /^https:\/\/images\.open(food|beauty|petfood|products)facts\.org\/images\/products\/[\w./-]+\.jpg$/.test(url) && !url.includes("..") ? url : "";
}

/** Name, brand and size in one line, as a shop writes it, in the language asked when there is one; null when the product is not listed. */
export function productFacts(code: string, locale: string, answer: unknown, host = ""): ProductFacts | null {
  const { product, status } = (answer ?? {}) as { product?: Record<string, unknown>; status?: unknown };
  if (!product || typeof product !== "object" || status === 0) return null;
  const name = [`product_name_${locale}`, "product_name", "product_name_fr", "product_name_ar", "product_name_en"]
    .map((k) => text(product[k], 120)).find(Boolean) ?? "";
  const brand = text(text(product.brands, 200).split(",")[0], 60);
  const size = text(product.quantity, 30).replace(/([.,]\d*?)0+(?=\D|$)/g, "$1").replace(/[.,](?=\D|$)/g, ""); // "400.0 g" is 400 g
  const parts = name || brand ? [name] : [];
  if (parts.length) for (const part of [brand, size]) if (part && !plain(parts.join(" ")).includes(plain(part))) parts.push(part);
  const at = host in SITES ? host : "world.openfoodfacts.org";
  return { name: parts.filter(Boolean).join(" ").slice(0, 200), photo: factsPhoto(product.image_front_url), source: `https://${at}/product/${code}`, site: SITES[at] };
}
