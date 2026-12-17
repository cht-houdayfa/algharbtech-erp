import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import type { TeacherAbsence } from "@/lib/school";

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const monthName = (month: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

export function MonthNav({ locale, month, href }: { locale: Locale; month: string; href: (m: string) => string }) {
  const link = "rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100";
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Link href={href(shiftMonth(month, -1))} className={link} aria-label="‹">‹</Link>
      <span className="min-w-36 text-center font-semibold">{monthName(month, locale)}</span>
      <Link href={href(shiftMonth(month, 1))} className={link} aria-label="›">›</Link>
    </div>
  );
}

/** "12/01/2027 – 14/01/2027" or "12/01/2027, 08:30 – 10:30". */
export function AbsenceWhen({ a, locale }: { a: TeacherAbsence; locale: Locale }) {
  if (a.partial) return <><bdi>{formatDate(a.date_from, locale)}</bdi>, <bdi dir="ltr">{a.start} – {a.end}</bdi></>;
  if (a.date_from === a.date_to) return <bdi>{formatDate(a.date_from, locale)}</bdi>;
  return <><bdi>{formatDate(a.date_from, locale)}</bdi> – <bdi>{formatDate(a.date_to, locale)}</bdi></>;
}

export function AbsenceCounts({ a, dict }: { a: TeacherAbsence; dict: Dictionary }) {
  const k = dict.school.absences;
  if (a.lessons === 0) return <span className="text-xs text-ink-500">{k.noLesson}</span>;
  return (
    <span className="flex flex-wrap gap-1.5 text-xs">
      {a.open > 0 && <span className="rounded-full bg-warning-100 px-2 py-0.5 font-semibold text-warning-700">{k.openN.replace("{n}", String(a.open))}</span>}
      {a.covered > 0 && <span className="rounded-full bg-success-100 px-2 py-0.5 text-success-700">{k.coveredN.replace("{n}", String(a.covered))}</span>}
      {a.study > 0 && <span className="rounded-full bg-sand-100 px-2 py-0.5">{k.studyN.replace("{n}", String(a.study))}</span>}
      {a.cancelled > 0 && <span className="rounded-full bg-danger-100 px-2 py-0.5 text-danger-700">{k.cancelledN.replace("{n}", String(a.cancelled))}</span>}
    </span>
  );
}
