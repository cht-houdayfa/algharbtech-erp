// What a public product database says about a barcode, turned into the name of a product (pure, tested).

export type ProductFacts = { name: string; source: string };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[\s.,'’-]/g, "");

/** Name, brand and size in one line, as a shop writes it, in the language asked when there is one; null when too little is known. */
export function productFacts(code: string, locale: string, answer: unknown): ProductFacts | null {
  const product = (answer as { product?: Record<string, unknown> } | null)?.product;
  if (!product || typeof product !== "object") return null;
  const name = [`product_name_${locale}`, "product_name", "product_name_fr", "product_name_ar", "product_name_en"]
    .map((k) => text(product[k], 120)).find(Boolean) ?? "";
  const brand = text(text(product.brands, 200).split(",")[0], 60), size = text(product.quantity, 30).replace(/([.,]\d*?)0+(?=\D|$)/g, "$1").replace(/[.,](?=\D|$)/g, ""); // "400.0 g" is 400 g
  if (!name && !brand) return null;
  const parts = [name];
  for (const part of [brand, size]) if (part && !plain(parts.join(" ")).includes(plain(part))) parts.push(part);
  return { name: parts.filter(Boolean).join(" ").slice(0, 200), source: `https://world.openfoodfacts.org/product/${code}` };
}
