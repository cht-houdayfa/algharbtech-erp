// Private schools (pure helpers, tested without Odoo).

/** A month typed as YYYY-MM (or a full date): its first day as YYYY-MM-01, or null when invalid. */
export function monthStart(value: unknown): string | null {
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(String(value ?? "").trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

/** The first day of the month `delta` months after a YYYY-MM-01 month. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** An amount typed with a comma or a dot, at most two decimals; null when invalid. Empty is 0. */
export function parseAmount(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!text) return 0;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text);
}

/** A percentage between 0 and 100; null when invalid. Empty is 0. */
export function parsePercent(value: unknown): number | null {
  const n = parseAmount(value);
  return n === null || n > 100 ? null : n;
}

/** Massar codes: a letter and nine digits, spaces ignored, upper-cased. */
export function normalizeMassar(value: unknown): string {
  return String(value ?? "").replace(/\s/g, "").toUpperCase();
}

export function validMassar(value: unknown): boolean {
  const code = normalizeMassar(value);
  return code === "" || /^[A-Z]\d{9}$/.test(code);
}

/** Share of a class's seats taken (0 to 1, null without a capacity) and whether it is full. */
export function classFill(students: number, capacity: number): { share: number | null; full: boolean } {
  if (!capacity) return { share: null, full: false };
  return { share: Math.min(students / capacity, 1), full: students >= capacity };
}

/** Badge tone of an invoice's payment state. */
export function paymentTone(state: string): "success" | "warning" | "danger" | "neutral" {
  if (state === "paid" || state === "in_payment") return "success";
  if (state === "partial") return "warning";
  if (state === "not_paid") return "danger";
  return "neutral";
}

/** Badge tone of each end-of-year decision. */
export const DECISION_TONE = { promoted: "success", repeat: "warning", graduated: "brand", left: "neutral" } as const;
/** The tone of each class council decision (lists of honour down to reprimand). */
export const DISTINCTION_TONE = { honour: "success", congrats: "success", encourage: "brand", warning: "warning", reprimand: "danger" } as const;

/** Timetable hours typed as 08:30, 8h30 or 8.30 -> "08:30"; null when invalid. */
export function parseTime(value: unknown): string | null {
  const m = /^([01]?\d|2[0-3])[:hH.]([0-5]\d)$/.exec(String(value ?? "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

export const WEEKDAYS = ["0", "1", "2", "3", "4", "5"] as const;

/** The name of a weekday of the timetable ("0" is Monday), in the reader's language. */
export function weekdayName(locale: string, day: string | number, style: "long" | "short" = "long"): string {
  const monday = Date.UTC(2024, 0, 1); // a Monday
  const tag = locale === "ar" ? "ar-MA" : locale;
  return new Intl.DateTimeFormat(tag, { weekday: style, timeZone: "UTC" }).format(new Date(monday + Number(day) * 86400000));
}

/** Hours as 1.5 -> "1 h 30" (the "h" is the same in the three languages of the school),
 * isolated left to right so that Arabic text around it does not turn it into "h 1". */
export function formatHours(hours: number): string {
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `\u2066${m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`}\u2069`;
}

/** Badge colour of an admission application's status. */
export const ADMISSION_TONES = { new: "brand", review: "brand", waitlist: "warning", accepted: "success", refused: "danger", cancelled: "neutral" } as const;
export const ADMISSION_FILTERS = ["open", "waitlist", "accepted", "refused", "cancelled", "all"] as const;
export type AdmissionFilter = (typeof ADMISSION_FILTERS)[number];

/** The list's filter from `?state=`: applications still to decide by default. */
export function admissionFilter(value: unknown): AdmissionFilter {
  return (ADMISSION_FILTERS as readonly string[]).includes(String(value)) ? (value as AdmissionFilter) : "open";
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Monday of the school week of a day ("YYYY-MM-DD"; Sunday belongs to the week before), or null. */
export function weekStart(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = utc(value);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return isoDay(d);
}

/** The day `days` after (or before) another. */
export function addDays(iso: string, days: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDay(d);
}

/** Monday to Saturday of the week starting on `monday`. */
export const weekDays = (monday: string) => [0, 1, 2, 3, 4, 5].map((i) => addDays(monday, i));

/** The two trips of a bus route: the morning trip to school and the afternoon trip home. */
export type Direction = "to_school" | "home";
export const DIRECTIONS: Direction[] = ["to_school", "home"];

/** Those legally responsible for a pupil (law 59.21, art. 7), and in whose name a family is billed. */
export const GUARDIAN_RELATIONS = ["father", "mother", "tutor", "kafil", "other"] as const;
export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];
export const PAYERS = ["guardian", "second", "other"] as const;
export type Payer = (typeof PAYERS)[number];
