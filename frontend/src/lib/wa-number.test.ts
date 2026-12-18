import { describe, expect, it } from "vitest";
import { waNumber } from "@/components/invite-share";

describe("waNumber", () => {
  it("turns a Moroccan mobile number into the international form for wa.me", () => {
    expect(waNumber("0612345678")).toBe("212612345678");
    expect(waNumber("06 12 34 56 78")).toBe("212612345678");
    expect(waNumber("+212 7 12 34 56 78")).toBe("212712345678");
    expect(waNumber("00212612345678")).toBe("212612345678");
  });
  it("leaves out anything else (WhatsApp then asks whom to send to)", () => {
    expect(waNumber("")).toBe("");
    expect(waNumber(null)).toBe("");
    expect(waNumber("0522123456")).toBe("212522123456"); // a landline may have WhatsApp Business
    expect(waNumber("12345")).toBe("");
  });
});
