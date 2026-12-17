import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import type { Incident, InfirmaryVisit, PupilExit } from "@/lib/school";

export const when = (value: string, locale: Locale) => <><bdi>{formatDate(value.slice(0, 10), locale)}</bdi> <bdi dir="ltr">{value.slice(11, 16)}</bdi></>;

/** "Temporary exclusion, 2 days from 05/01/2027". */
export function MeasureText({ k, locale, i }: { k: Dictionary["school"]["life"]; locale: Locale; i: Pick<Incident, "measure" | "exclusion_days" | "exclusion_from"> }) {
  if (!i.measure) return null;
  return (
    <>{k.measures[i.measure]}{i.measure === "exclusion" && i.exclusion_from && <> · {k.exclusionText.replace("{n}", String(i.exclusion_days))} <bdi>{formatDate(i.exclusion_from, locale)}</bdi></>}</>
  );
}

export function IncidentLine({ dict, locale, i, showPupil = true }: { dict: Dictionary; locale: Locale; i: Pick<Incident, "date" | "kind" | "description" | "measure" | "exclusion_days" | "exclusion_from" | "decision_note"> & Partial<Incident>; showPupil?: boolean }) {
  const k = dict.school.life;
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{showPupil && i.student_name && <><bdi>{i.student_name}</bdi> <bdi className="text-xs font-normal text-ink-500">{i.class_name}</bdi> · </>}{k.kinds[i.kind]}</span>
        <span className="text-xs text-ink-500"><bdi>{formatDate(i.date, locale)}</bdi>{i.reported_by && <> · <bdi>{i.reported_by}</bdi></>}</span>
      </p>
      <p dir="auto" className="mt-0.5 whitespace-pre-line text-start">{i.description}</p>
      {i.measure && (
        <p className="mt-1 rounded-lg bg-sand-100 px-3 py-1.5 text-xs">
          <span className="font-semibold"><MeasureText k={k} locale={locale} i={i} /></span>{i.decision_note && <> · <bdi>{i.decision_note}</bdi></>}
        </p>
      )}
    </div>
  );
}

export function ExitLine({ dict, locale, e, showPupil = true }: { dict: Dictionary; locale: Locale; e: Pick<PupilExit, "out_at" | "back_at" | "reason" | "picked_by" | "relation"> & Partial<PupilExit>; showPupil?: boolean }) {
  const k = dict.school.life;
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{showPupil && e.student_name && <><bdi>{e.student_name}</bdi> <bdi className="text-xs font-normal text-ink-500">{e.class_name}</bdi> · </>}{k.reasons[e.reason]}</span>
        <span className="text-xs text-ink-500">{when(e.out_at, locale)}</span>
      </p>
      <p className="text-xs text-ink-500">
        {k.withPerson.replace("{name}", e.picked_by)} ({k.relations[e.relation]}){e.id_number && <> · <bdi dir="ltr">{e.id_number}</bdi></>}
        {e.back_at && <> · {k.backAt} <bdi dir="ltr">{e.back_at.slice(11, 16)}</bdi></>}{e.note && <> · <bdi>{e.note}</bdi></>}
      </p>
    </div>
  );
}

export function VisitLine({ dict, locale, v, showPupil = true }: { dict: Dictionary; locale: Locale; v: InfirmaryVisit; showPupil?: boolean }) {
  const k = dict.school.life;
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{showPupil && <><bdi>{v.student_name}</bdi> <bdi className="text-xs font-normal text-ink-500">{v.class_name}</bdi> · </>}<bdi>{v.complaint}</bdi></span>
        <span className="text-xs text-ink-500">{when(v.at, locale)}</span>
      </p>
      <p className="text-xs text-ink-500">{k.actions[v.action]}{v.by && <> · <bdi>{v.by}</bdi></>}</p>
      {v.care_note && <p dir="auto" className="mt-1 rounded-lg bg-sand-100 px-3 py-1.5 text-start text-xs">{v.care_note}</p>}
    </div>
  );
}
