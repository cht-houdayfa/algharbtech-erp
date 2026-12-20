import { describe, expect, it } from "vitest";
import { readHealthForm } from "./health-form";

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};

describe("readHealthForm", () => {
  it("reads the values and the ticks", () => {
    const { vals, error } = readHealthForm(form({ allergy_level: "severe", allergies: " peanuts ", epipen: "1", share_alerts: "1", blood_group: "O+" }));
    expect(error).toBeUndefined();
    expect(vals).toMatchObject({ allergy_level: "severe", allergies: "peanuts", epipen: true, share_alerts: true, asthma: false, blood_group: "O+" });
  });

  it("asks what the pupil is allergic to", () => {
    expect(readHealthForm(form({ allergy_level: "mild" })).error).toBe("allergyWhat");
  });

  it("refuses a bad phone and a contact without a phone", () => {
    expect(readHealthForm(form({ doctor_phone: "call me" })).error).toBe("phone");
    expect(readHealthForm(form({ contact1_name: "Aunt Fatima" })).error).toBe("contactPhone");
    expect(readHealthForm(form({ contact1_name: "Aunt Fatima", contact1_phone: "+212 661-23 45 67" })).error).toBeUndefined();
  });

  it("drops unknown choices", () => {
    const { vals } = readHealthForm(form({ allergy_level: "deadly", blood_group: "Z" }));
    expect(vals).toMatchObject({ allergy_level: "none", blood_group: "" });
  });
});
