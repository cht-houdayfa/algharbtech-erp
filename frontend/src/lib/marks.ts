// Typing marks quickly: a number, an absence (with the make-up mark after it), or an exemption, in any of the
// three languages. Marks are on the level's scale (10 or 20).

export type CellStatus = "given" | "absent" | "exempt";
export type GradeCell = { status: CellStatus; mark: number | null; makeup: number | null };

const ABSENT = ["a", "abs", "absent", "absente", "غ", "غائب", "غائبة", "غ.", "غياب"];
const EXEMPT = ["e", "ex", "exempt", "exempted", "d", "disp", "dispense", "dispensé", "dispensée", "م", "معفى", "معفاة", "إعفاء"];
const TOKENS: Record<"ar" | "fr" | "en", { absent: string; exempt: string }> = {
  ar: { absent: "غ", exempt: "م" }, fr: { absent: "abs", exempt: "disp" }, en: { absent: "abs", exempt: "ex" },
};

function number(raw: string, scale: number): number | null {
  const text = raw.replace(",", ".").trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  const n = Number(text);
  return n >= 0 && n <= scale ? n : null;
}

/** What the teacher typed: null when empty, "invalid" when it is not a mark. */
export function parseCell(input: unknown, scale: number): GradeCell | null | "invalid" {
  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) return null;
  const n = number(raw, scale);
  if (n !== null) return { status: "given", mark: n, makeup: null };
  const [word, ...rest] = raw.split(/[\s:/→>-]+/).filter(Boolean);
  if (EXEMPT.includes(word) && rest.length === 0) return { status: "exempt", mark: null, makeup: null };
  if (ABSENT.includes(word)) {
    if (rest.length === 0) return { status: "absent", mark: null, makeup: null };
    const makeup = rest.length === 1 ? number(rest[0], scale) : null;
    return makeup === null ? "invalid" : { status: "absent", mark: null, makeup };
  }
  return "invalid";
}

/** A stored cell as the teacher would type it again. */
export function formatCell(cell: GradeCell | null | undefined, lang: string): string {
  if (!cell) return "";
  const t = TOKENS[(lang as "ar" | "fr" | "en")] ?? TOKENS.en;
  if (cell.status === "exempt") return t.exempt;
  if (cell.status === "absent") return cell.makeup === null ? t.absent : `${t.absent} ${cell.makeup}`;
  return cell.mark === null ? "" : String(cell.mark);
}

/** A change-log value ("12.5", "abs", "abs:11", "ex", "" out of 20) on the level's scale. */
export function formatLogCode(code: string, scale: number, lang: string): string {
  const t = TOKENS[(lang as "ar" | "fr" | "en")] ?? TOKENS.en;
  const k = scale / 20;
  const show = (v: string) => String(Math.round(Number(v) * k * 100) / 100);
  if (!code) return "—";
  if (code === "ex") return t.exempt;
  if (code === "abs") return t.absent;
  if (code.startsWith("abs:")) return `${t.absent} ${show(code.slice(4))}`;
  return show(code);
}
