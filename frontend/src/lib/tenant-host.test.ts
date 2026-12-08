import { describe, expect, it } from "vitest";
import { suggestSlug, tenantFromHost, tenantUrl } from "./tenant-host";

describe("tenantFromHost", () => {
  it("reads the company from its sub-domain", () => {
    expect(tenantFromHost("souk-pro.algharb.ma", "algharb.ma")).toBe("souk-pro");
    expect(tenantFromHost("Souk-Pro.Algharb.MA:443", "algharb.ma")).toBe("souk-pro");
    expect(tenantFromHost("atlas.localhost:3100", "localhost:3100")).toBe("atlas");
  });

  it("gives null on the root domain, www, deeper names and other domains", () => {
    expect(tenantFromHost("algharb.ma", "algharb.ma")).toBeNull();
    expect(tenantFromHost("www.algharb.ma", "algharb.ma")).toBeNull();
    expect(tenantFromHost("a.b.algharb.ma", "algharb.ma")).toBeNull();
    expect(tenantFromHost("souk.evil.ma", "algharb.ma")).toBeNull();
    expect(tenantFromHost("x_y.algharb.ma", "algharb.ma")).toBeNull();
    expect(tenantFromHost(null, "algharb.ma")).toBeNull();
  });
});

describe("tenantUrl", () => {
  it("builds the company's address", () => {
    expect(tenantUrl("atlas", "algharb.ma", "https", "/fr/login")).toBe("https://atlas.algharb.ma/fr/login");
    expect(tenantUrl("atlas", "localhost:3100", "http")).toBe("http://atlas.localhost:3100/");
  });
});

describe("suggestSlug", () => {
  it("turns a company name into an address", () => {
    expect(suggestSlug("Souk Pro SARL")).toBe("souk-pro");
    expect(suggestSlug("Société Générale d'Équipement")).toBe("generale-d-equipement");
    expect(suggestSlug("شركة الأطلس")).toBe("");
  });
});
