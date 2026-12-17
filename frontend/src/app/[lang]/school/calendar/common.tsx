import { Badge } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import type { CalendarEntry, CalendarKind } from "@/lib/school";

const TONES: Record<CalendarKind, "brand" | "success" | "warning" | "neutral"> = {
  public: "brand", vacation: "success", closure: "warning", event: "neutral",
};

/** "12 Oct 2026" or "18 Oct 2026 – 25 Oct 2026". */
export function CalendarDates({ e, locale }: { e: Pick<CalendarEntry, "date_from" | "date_to">; locale: Locale }) {
  return e.date_from === e.date_to ? <bdi>{formatDate(e.date_from, locale)}</bdi>
    : <><bdi>{formatDate(e.date_from, locale)}</bdi> – <bdi>{formatDate(e.date_to, locale)}</bdi></>;
}

/** One entry of the school calendar: name, kind, days, levels. */
export function CalendarLine({ dict, locale, e }: { dict: Dictionary; locale: Locale; e: CalendarEntry }) {
  const k = dict.school.calendar;
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{e.name}</span>
        <span className="flex flex-wrap gap-1">
          <Badge tone={TONES[e.kind]}>{k.kinds[e.kind]}</Badge>
          {e.estimated && <Badge tone="neutral">{k.estimated}</Badge>}
        </span>
      </p>
      <p className="text-xs text-ink-500">
        <CalendarDates e={e} locale={locale} />
        {e.levels.length > 0 && <> · {e.levels.join(", ")}</>}
        {e.note && <> · <bdi>{e.note}</bdi></>}
      </p>
    </div>
  );
}

/** Upcoming days off and events, for the home pages. */
export function UpcomingCalendar({ dict, locale, entries, title }: { dict: Dictionary; locale: Locale; entries: CalendarEntry[]; title?: string }) {
  if (entries.length === 0) return null;
  return (
    <div>
      <h2 className="mb-2 font-semibold">{title ?? dict.school.calendar.upcoming}</h2>
      <ul className="divide-y divide-sand-100">
        {entries.map((e) => <li key={e.id} className="py-2"><CalendarLine dict={dict} locale={locale} e={e} /></li>)}
      </ul>
    </div>
  );
}
