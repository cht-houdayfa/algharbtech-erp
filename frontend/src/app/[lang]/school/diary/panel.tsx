import Link from "next/link";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { diaryFileHref, fileSize } from "@/lib/diary-files";
import type { Diary, DiaryEntry, DiaryFile } from "@/lib/school";
import { addDays, weekDays, weekdayName } from "@/lib/school-query";
import { DeleteDiary, DiaryForm, type DiaryDraft } from "./forms";

/** The files of an entry, to open or download (`student`: a parent's link for that child). */
export function DiaryFiles({ dict, locale, files, student }: { dict: Dictionary; locale: Locale; files?: DiaryFile[]; student?: number }) {
  if (!files?.length) return null;
  return (
    <ul aria-label={dict.school.diary.files} className="mt-1.5 flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id}>
          <a href={diaryFileHref(f.id, student)} target="_blank" rel="noopener"
            className="inline-flex max-w-64 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs ring-1 ring-sand-200 hover:bg-sand-100">
            <span aria-hidden>{f.mimetype.startsWith("image/") ? "🖼️" : "📄"}</span>
            <bdi className="truncate font-semibold text-brand-700">{f.name}</bdi>
            <bdi dir="ltr" className="shrink-0 text-ink-500">{fileSize(f.size, locale)}</bdi>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** One school week of a class diary, day by day (read-only; `edit` builds the link to change an entry). */
export function DiaryWeek({ dict, locale, start, today, entries, edit, empty, student }: {
  dict: Dictionary; locale: Locale; start: string; today: string; entries: DiaryEntry[];
  edit?: (e: DiaryEntry) => string | null; empty: string; student?: number;
}) {
  const k = dict.school.diary;
  return (
    <div className="flex flex-col gap-3">
      {weekDays(start).map((day, i) => {
        const rows = entries.filter((e) => e.date === day);
        return (
          <section key={day} className={`rounded-xl p-4 ring-1 ${day === today ? "bg-brand-50/60 ring-brand-100" : "bg-white ring-sand-200"}`}>
            <h3 className="mb-2 text-sm font-semibold">
              {weekdayName(locale, String(i))} <span className="font-normal text-ink-500"><bdi>{formatDate(day, locale)}</bdi></span>
            </h3>
            {rows.length === 0 ? <p className="text-xs text-ink-500">{empty}</p> : (
              <ul className="flex flex-col divide-y divide-sand-100">
                {rows.map((e) => {
                  const href = edit?.(e);
                  return (
                    <li key={e.id} className="py-2 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="flex flex-wrap items-baseline gap-x-2 font-semibold"><bdi>{e.subject_name}</bdi>{e.teacher_name && <bdi className="text-xs font-normal text-ink-500">{e.teacher_name}</bdi>}</p>
                        {href && <Link href={href} className="text-xs font-semibold text-brand-700 hover:underline">{k.edit}</Link>}
                      </div>
                      {e.content && <p dir="auto" className="mt-1 whitespace-pre-line text-start">{e.content}</p>}
                      {e.homework && (
                        <p className="mt-1.5 rounded-lg bg-accent-500/10 px-3 py-1.5 text-start">
                          <span className="block font-semibold">{k.homeworkFor.replace("{date}", e.due_date ? formatDate(e.due_date, locale) : "")}</span>
                          <span dir="auto" className="block whitespace-pre-line text-start">{e.homework}</span>
                        </p>
                      )}
                      <DiaryFiles dict={dict} locale={locale} files={e.files} student={student} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Homework still to do, by due date. */
export function HomeworkList({ dict, locale, homework, today, student }: {
  dict: Dictionary; locale: Locale; homework: DiaryEntry[]; today: string; student?: number;
}) {
  const k = dict.school.diary;
  if (homework.length === 0) return <p className="text-sm text-ink-500">{k.noHomework}</p>;
  return (
    <ul className="flex flex-col divide-y divide-sand-100 text-sm">
      {homework.map((h) => (
        <li key={h.id} className="py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <bdi className="font-semibold">{h.subject_name}</bdi>
            <span className={`text-xs ${h.due_date === today ? "font-semibold text-danger-700" : h.due_date === addDays(today, 1) ? "font-semibold text-warning-700" : "text-ink-500"}`}>
              {h.due_date === today ? k.dueToday : h.due_date === addDays(today, 1) ? k.dueTomorrow : h.due_date ? formatDate(h.due_date, locale) : ""}
            </span>
          </p>
          <p dir="auto" className="mt-0.5 whitespace-pre-line text-start">{h.homework}</p>
          <DiaryFiles dict={dict} locale={locale} files={h.files} student={student} />
        </li>
      ))}
    </ul>
  );
}

/** Previous / this / next week links. */
export function WeekNav({ dict, locale, start, end, href }: { dict: Dictionary; locale: Locale; start: string; end: string; href: (week: string) => string }) {
  const k = dict.school.diary;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Link href={href(addDays(start, -7))} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100">{k.previous}</Link>
      <span className="px-2 font-semibold"><bdi>{formatDate(start, locale)}</bdi> – <bdi>{formatDate(end, locale)}</bdi></span>
      <Link href={href(addDays(start, 7))} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100">{k.next}</Link>
      <Link href={href("")} className="rounded-lg px-3 py-1.5 text-brand-700 hover:bg-brand-50">{k.thisWeek}</Link>
    </div>
  );
}

/** The whole editing view of a class diary: the week, the homework and the form (office staff and teachers). */
export function DiaryPanel({ dict, locale, diary, base, query = {}, editId }: {
  dict: Dictionary; locale: Locale; diary: Diary; base: string; query?: Record<string, string>; editId: number | null;
}) {
  const k = dict.school.diary;
  const editable = diary.subjects.filter((s) => s.editable);
  const editableIds = new Set(editable.map((s) => s.id));
  const week = diary.week_start;
  const thisWeek = diary.today >= diary.week_start && diary.today <= diary.week_end;
  const link = (w: string, extra = "") => {
    const qs = new URLSearchParams({ ...query, ...(w ? { week: w } : {}), ...(extra ? { edit: extra } : {}) }).toString();
    return qs ? `${base}?${qs}` : base;
  };
  const editing = editId ? diary.entries.find((e) => e.id === editId) ?? null : null;
  // A new entry: today (or the week's Monday) and the subject the timetable has first that day.
  const day = editing?.date ?? (thisWeek ? diary.today : week);
  const weekday = String((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7);
  const planned = diary.slots.find((s) => s.weekday === weekday && editableIds.has(s.subject_id));
  const draft = editing
    ? { subject: String(editing.subject_id), date: editing.date, content: editing.content, homework: editing.homework, due_date: editing.due_date ?? "" }
    : { subject: String(planned?.subject_id ?? (editable.length === 1 ? editable[0].id : "")), date: day, content: "", homework: "", due_date: "" };
  const back = link(thisWeek ? "" : week);
  const canWrite = !diary.closed && editable.length > 0;
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-4 xl:col-span-2">
        <WeekNav dict={dict} locale={locale} start={diary.week_start} end={diary.week_end} href={(w) => link(w)} />
        <DiaryWeek dict={dict} locale={locale} start={diary.week_start} today={diary.today} entries={diary.entries} empty={k.noLesson}
          edit={canWrite ? (e) => (editableIds.has(e.subject_id) ? link(thisWeek ? "" : week, String(e.id)) : null) : undefined} />
      </div>
      <div className="flex flex-col gap-6">
        {diary.closed ? <Card><p className="text-sm text-warning-700">{k.closed}</p></Card> : canWrite && (
          <Card>
            <h2 className="mb-3 font-semibold">{editing ? k.editTitle : k.write}</h2>
            <DiaryFormSlot dict={dict} locale={locale} diary={diary} back={back} subjects={editable} draft={draft} editing={Boolean(editing)}
              files={editing?.files ?? []} />
            {editing && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <Link href={back} className="text-xs text-ink-500 hover:underline">{k.cancel}</Link>
                <DeleteDiary t={dict.school} locale={locale} entry={editing.id} back={back} />
              </div>
            )}
          </Card>
        )}
        <Card>
          <h2 className="mb-3 font-semibold">{k.homeworkTitle}</h2>
          <HomeworkList dict={dict} locale={locale} homework={diary.homework} today={diary.today} />
        </Card>
      </div>
    </div>
  );
}

function DiaryFormSlot({ dict, locale, diary, back, subjects, draft, editing, files }: {
  dict: Dictionary; locale: Locale; diary: Diary; back: string;
  subjects: { id: number; name: string }[]; draft: DiaryDraft; editing: boolean; files: DiaryFile[];
}) {
  // Remounted per entry so the uncontrolled fields take the entry's values.
  return <DiaryForm key={`${draft.subject}-${draft.date}-${editing}`} t={dict.school} locale={locale} classId={diary.class.id}
    back={back} subjects={subjects} draft={draft} editing={editing} min={diary.week_start} max={diary.week_end} files={files} />;
}
