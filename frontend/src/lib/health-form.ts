/** The health record form's fields, read from a FormData the same way by the office's and the family's actions. */
export const HEALTH_TEXTS = ["allergies", "conditions_note", "special_needs", "medication", "emergency_plan", "doctor_name", "doctor_phone", "insurance",
  "vaccines_note", "contact1_name", "contact1_relation", "contact1_phone", "contact2_name", "contact2_relation", "contact2_phone"] as const;
export const HEALTH_FLAGS = ["epipen", "vaccines_ok", "asthma", "diabetes", "epilepsy", "heart", "share_alerts"] as const;
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const LONG = new Set<string>(["special_needs", "medication", "emergency_plan"]);
const LEVELS = ["none", "mild", "severe"];
const PHONE = /^\+?[0-9 .\-()]{6,20}$/;

export function readHealthForm(form: FormData) {
  const values: Record<string, string> = {};
  for (const k of HEALTH_TEXTS) values[k] = String(form.get(k) ?? "").trim().slice(0, LONG.has(k) ? 1000 : 300);
  for (const k of HEALTH_FLAGS) values[k] = form.get(k) === "1" ? "1" : "";
  values.blood_group = BLOOD.includes(String(form.get("blood_group"))) ? String(form.get("blood_group")) : "";
  values.allergy_level = LEVELS.includes(String(form.get("allergy_level"))) ? String(form.get("allergy_level")) : "none";
  let error: string | undefined;
  if (values.allergy_level !== "none" && !values.allergies) error = "allergyWhat";
  else if (["doctor_phone", "contact1_phone", "contact2_phone"].some((k) => values[k] && !PHONE.test(values[k]))) error = "phone";
  else if (values.contact1_name && !values.contact1_phone) error = "contactPhone";
  const vals: Record<string, string | boolean> = { blood_group: values.blood_group, allergy_level: values.allergy_level };
  for (const k of HEALTH_TEXTS) vals[k] = values[k];
  for (const k of HEALTH_FLAGS) vals[k] = values[k] === "1";
  return { values, vals, error };
}
