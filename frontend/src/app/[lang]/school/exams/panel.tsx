import Link from "next/link";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import type { Exam, ExamCalendar } from "@/lib/school";
import { addDays, weekdayName } from "@/lib/school-query";
import { DeleteExam, ExamForm, type ExamDraft } from "./forms";

const weekday = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Tests and exams by day, read-only. */
export function ExamList({ dict, locale, exams, edit, canChange, back, empty }: {
  dict: Dictionary; locale: Locale; exams: (Omit<Exam, "crowded"> & { crowded?: boolean })[];
  edit?: (e: Exam["id"]) => string; canChange?: boolean; back?: string; empty: string;
}) {
  const k = dict.school.exams;
  if (exams.length === 0) return <p className="text-sm text-ink-500">{empty}</p>;
  const days = [...new Set(exams.map((e) => e.date))].sort();
  return (
    <div className="flex flex-col gap-3">
      {days.map((day) => {
        const rows = exams.filter((e) => e.date === day);
        const crowded = rows.some((e) => e.crowded);
        return (
          <section key={day} className={`rounded-xl p-4 ring-1 ${crowded ? "bg-warning-100/40 ring-warning-500/40" : "bg-white ring-sand-200"}`}>
            <h3 className="mb-2 flex flex-wrap items-baseline gap-2 text-sm font-semibold">
              {weekdayName(locale, weekday(day))} <span className="font-normal text-ink-500"><bdi>{formatDate(day, locale)}</bdi></span>
              {crowded && <span className="rounded-full bg-warning-100 px-2 py-0.5 text-xs font-semibold text-warning-700">{k.crowded}</span>}
            </h3>
            <ul className="flex flex-col divide-y divide-sand-100">
              {rows.map((e) => (
                <li key={e.id} className="py-2 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="flex flex-wrap items-baseline gap-x-2 font-semibold">
                      <bdi>{e.subject_name}</bdi>
                      <bdi className="text-xs font-normal text-ink-500">{e.class_name}</bdi>
                      <span className="rounded-full bg-sand-100 px-2 py-0.5 text-xs font-normal">{k.kinds[e.kind]}</span>
                    </p>
                    {canChange && edit && (
                      <span className="flex items-baseline gap-3">
                        <Link href={edit(e.id)} className="text-xs font-semibold text-brand-700 hover:underline">{k.edit}</Link>
                        {back && <DeleteExam t={dict.school} locale={locale} exam={e.id} back={back} />}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {e.start && <><bdi dir="ltr">{e.start}</bdi> · </>}{k.minutes.replace("{n}", String(e.duration))} · {k.termTest.replace("{term}", e.term).replace("{n}", String(e.test))}
                    {e.teacher_name && <> · <bdi>{e.teacher_name}</bdi></>}
                  </p>
                  {e.topics && <p dir="auto" className="mt-1 whitespace-pre-line text-start">{e.topics}</p>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The planner: tests of the period with its classes' crowded days, and the form to plan or move one. */
export function ExamsPanel({ dict, locale, cal, base, query, editId }: {
  dict: Dictionary; locale: Locale; cal: ExamCalendar; base: string; query: Record<string, string>; editId: number | null;
}) {
  const k = dict.school.exams;
  const href = (extra: Record<string, string>) => `${base}?${new URLSearchParams({ ...query, ...extra })}`;
  const back = href({});
  const first = query.class ? cal.choices.find((c) => String(c.class_id) === query.class) : undefined;
  const editing = editId ? cal.exams.find((e) => e.id === editId) : undefined;
  const draft: ExamDraft = editing
    ? { id: String(editing.id), pair: `${editing.class_id}:${editing.subject_id}`, date: editing.date, kind: editing.kind, start: editing.start,
      duration: String(editing.duration), test: String(editing.test), topics: editing.topics }
    : { id: "", pair: first ? `${first.class_id}:${first.subject_id}` : "", date: "", kind: "test", start: "", duration: "60", test: "1", topics: "" };
  const span = 60;
  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="flex flex-col gap-3 xl:col-span-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={href({ from: addDays(cal.date_from, -span) })} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100">{k.earlier}</Link>
          <Link href={href({})} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100">{k.upcoming}</Link>
          <Link href={href({ from: addDays(cal.date_to, 1) })} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100">{k.later}</Link>
          <span className="text-ink-500"><bdi>{formatDate(cal.date_from, locale)}</bdi> – <bdi>{formatDate(cal.date_to, locale)}</bdi></span>
        </div>
        <ExamList dict={dict} locale={locale} exams={cal.exams} canChange back={back} empty={k.none}
          edit={(id) => `${href({ edit: String(id) })}#plan`} />
      </div>
      <Card className="h-fit xl:col-span-2">
        <h2 id="plan" className="mb-1 font-semibold">{editing ? k.editTitle : k.addTitle}</h2>
        <p className="mb-4 text-sm text-ink-500">{k.addHelp.replace("{n}", String(cal.max_day))}</p>
        {cal.choices.length === 0 ? <p className="text-sm text-ink-500">{k.noChoices}</p> : (
          <ExamForm key={editing ? editing.id : "new"} t={dict.school} locale={locale} back={back} choices={cal.choices} kinds={cal.kinds} draft={draft} />
        )}
        {editing && <Link href={back} className="mt-3 inline-block text-sm text-ink-500 hover:underline">{k.cancelEdit}</Link>}
      </Card>
    </div>
  );
}
