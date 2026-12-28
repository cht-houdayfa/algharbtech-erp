import { describe, expect, it } from "vitest";
import { factsPhoto, productFacts } from "./product-facts";
import { fitInside, jpegData } from "./photo";
import { isPublicBarcode } from "./barcode";

describe("productFacts", () => {
  const of = (product: unknown, locale = "fr") => productFacts("6111242100992", locale, { status: 1, product })?.name;
  it("joins name, brand and size once each", () => {
    expect(of({ product_name: "Lait entier", brands: "Centrale,Danone", quantity: "1 L" })).toBe("Lait entier Centrale 1 L");
    expect(of({ product_name: "Nutella 400g", brands: "Nutella", quantity: "400 g" })).toBe("Nutella 400g");
    expect(of({ product_name: "Nutella", brands: "Ferrero", quantity: "400.0 g" })).toBe("Nutella Ferrero 400 g");
    expect(of({ product_name: "Eau", quantity: "1.50 L" })).toBe("Eau 1.5 L");
    expect(of({ product_name: "Eau", quantity: "6 x 100 g" })).toBe("Eau 6 x 100 g");
    expect(of({ product_name: "", brands: "Sidi Ali", quantity: "1,5 L" })).toBe("Sidi Ali 1,5 L");
  });
  it("prefers the person's language", () => {
    const p = { product_name: "Tea", product_name_ar: "شاي", brands: "سلطان" };
    expect(of(p, "ar")).toBe("شاي سلطان");
    expect(of(p, "fr")).toBe("Tea سلطان");
  });
  it("knows when it knows nothing", () => {
    for (const p of [undefined, null]) expect(of(p)).toBeUndefined();
    expect(productFacts("1", "ar", { status: 0, product: {} })).toBeNull();
    // Listed, but nobody has written its name yet.
    for (const p of [{}, { product_name: "  ", quantity: "1 kg" }, { product_name: 5 }]) expect(of(p)).toBe("");
    expect(productFacts("1", "ar", null)).toBeNull();
  });
});

describe("where it comes from", () => {
  const image_front_url = "https://images.openbeautyfacts.org/images/products/611/126/415/3709/front_en.6.400.jpg";
  it("names the sister database that answered", () => {
    expect(productFacts("6111264153709", "ar", { status: 1, product: { image_front_url } }, "world.openbeautyfacts.org"))
      .toEqual({ name: "", photo: image_front_url, source: "https://world.openbeautyfacts.org/product/6111264153709", site: "Open Beauty Facts" });
    expect(productFacts("1", "ar", { product: {} }, "evil.example")?.site).toBe("Open Food Facts");
  });
  it("takes pictures from these databases only", () => {
    expect(factsPhoto(image_front_url)).toBe(image_front_url);
    for (const u of ["http://images.openfoodfacts.org/images/products/1.jpg", "https://images.openfoodfacts.org.evil.example/images/products/1.jpg", "https://127.0.0.1/images/products/1.jpg", "https://images.openfoodfacts.org/images/products/../../x.jpg", 5, undefined]) expect(factsPhoto(u)).toBe("");
  });
});

describe("isPublicBarcode", () => {
  it("accepts makers' codes only", () => {
    for (const c of ["3017624010701", "036000291452", "96385074"]) expect(isPublicBarcode(c)).toBe(true);
    for (const c of ["3017624010702", "2000099000019", "ABC", "", "123", "../../x"]) expect(isPublicBarcode(c)).toBe(false);
  });
});

describe("photo", () => {
  it("fits the longest side, never enlarging", () => {
    expect(fitInside(4032, 3024)).toEqual({ width: 1024, height: 768 });
    expect(fitInside(300, 200)).toEqual({ width: 300, height: 200 });
  });
  it("takes JPEG data only", () => {
    expect(jpegData("data:image/jpeg;base64,/9j/AA==")).toBe("/9j/AA==");
    expect(jpegData("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(jpegData("")).toBeNull();
  });
});
