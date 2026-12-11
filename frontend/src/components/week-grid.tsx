import type { ReactNode } from "react";
import type { Lesson } from "@/lib/school";
import { WEEKDAYS, weekdayName } from "@/lib/school-query";

type Show = "class" | "teacher" | "room";

/** A school week, Monday to Saturday: one column per day, its lessons in order of time. Days stack on a phone. */
export function WeekGrid({ locale, lessons, show, empty, today, extra }: {
  locale: string; lessons: Lesson[]; show: Show[]; empty: string; today?: string;
  /** Something to add under a lesson, e.g. a button to remove it. */
  extra?: (lesson: Lesson) => ReactNode;
}) {
  const days = WEEKDAYS.filter((d) => d !== "5" || lessons.some((l) => l.weekday === "5"));
  const label = (l: Lesson, key: Show) => (key === "class" ? l.class_name : key === "teacher" ? l.teacher_name : l.room_name);
  return (
    <div className={`grid gap-3 sm:grid-cols-2 ${days.length === 6 ? "xl:grid-cols-6" : "xl:grid-cols-5"}`}>
      {days.map((day) => {
        const mine = lessons.filter((l) => l.weekday === day).sort((a, b) => a.start.localeCompare(b.start));
        return (
          <section key={day} aria-label={weekdayName(locale, day)}
            className={`rounded-xl p-2 ${day === today ? "bg-brand-50 ring-1 ring-brand-500" : "bg-sand-50"}`}>
            <h3 className="mb-2 px-1 text-sm font-semibold">{weekdayName(locale, day)}</h3>
            {mine.length === 0 ? <p className="px-1 pb-1 text-xs text-ink-500">{empty}</p> : (
              <ul className="flex flex-col gap-2">
                {mine.map((l) => (
                  <li key={l.id} className="rounded-lg bg-white p-2 text-sm shadow-sm ring-1 ring-sand-200">
                    <p dir="ltr" className="text-xs tabular-nums text-ink-500 rtl:text-end">{l.start} – {l.end}</p>
                    <p className="font-semibold">{l.subject_name}</p>
                    {show.map((key) => label(l, key) && <p key={key} className="text-xs text-ink-500"><bdi>{label(l, key)}</bdi></p>)}
                    {extra?.(l)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
