import "server-only";
import { isPublicBarcode } from "./barcode";
import { productFacts, type ProductFacts } from "./product-facts";
import { takeLookupSlot } from "./rate-limit";

// Open Food Facts (openfoodfacts.org): free, filled in by volunteers, open data (ODbL). Only the barcode is sent, by
// our server: nothing about the shop or the person. `product_type=all` also finds soap, cosmetics and other goods.
const FIELDS = "product_name,product_name_ar,product_name_fr,product_name_en,brands,quantity,image_front_url";
// The project asks clients to say who they are; set PRODUCT_LOOKUP_AGENT to "name/version (contact)".
const agent = () => process.env.PRODUCT_LOOKUP_AGENT || "retail-stock-form/1.0";

/** Facts about a barcode, null when the database does not know it; throws when it cannot be asked now. */
export async function lookupProduct(code: string, locale: string): Promise<ProductFacts | null> {
  if (!isPublicBarcode(code)) return null;
  if (!takeLookupSlot()) throw new Error("busy");
  const res = await fetch(`${process.env.PRODUCT_LOOKUP_URL || "https://world.openfoodfacts.org"}/api/v2/product/${code}?product_type=all&fields=${FIELDS}`, {
    headers: { "User-Agent": agent(), Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return productFacts(code, locale, await res.json(), new URL(res.url).host);
}

const MAX_PHOTO = 1024 * 1024;

/** The database's picture as a data URL, fetched by our server so the person's phone talks to nobody else; null when it cannot be had. */
export async function factsPhotoData(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": agent() }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_PHOTO) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_PHOTO || data.subarray(0, 3).toString("hex") !== "ffd8ff") return null;
    return `data:image/jpeg;base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}
