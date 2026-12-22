import Link from "next/link";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Term } from "@/lib/school";

type View = "marks" | "council" | "analysis" | "settings";

/** Marks · Class council · Analysis · Settings, keeping the class and the term. */
export function GradesNav({ t, locale, active, classId, term, manager }: {
  t: Dictionary["school"]; locale: Locale; active: View; classId?: number; term?: Term; manager?: boolean;
}) {
  const base = `/${locale}/school/grades`;
  const q = new URLSearchParams({ ...(classId ? { class: String(classId) } : {}), ...(term ? { term } : {}) }).toString();
  const items: [View, string, string][] = [
    ["marks", base, t.grades.marks], ["council", `${base}/council`, t.grades.council],
    ["analysis", `${base}/analysis`, t.grades.analysis], ...(manager ? [["settings", `${base}/settings`, t.grades.settings] as [View, string, string]] : []),
  ];
  return (
    <nav className="mb-6 flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
      {items.map(([key, href, label]) => (
        <Link key={key} href={q && key !== "settings" ? `${href}?${q}` : href} aria-current={key === active ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 ${key === active ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{label}</Link>
      ))}
    </nav>
  );
}

/** Class and term pickers of the grades screens. */
export function ClassTermPicker({ t, action, classes, classId, term, extra }: {
  t: Dictionary["school"]; action: string; classes: { id: number; name: string; level_name: string }[]; classId: number; term: Term;
  extra?: Record<string, string>;
}) {
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      {Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="text-sm"><span className="mb-1 block text-ink-500">{t.students.class}</span>
        <select name="class" defaultValue={classId} className={`${inputClass} w-48`}>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
        </select>
      </label>
      <label className="text-sm"><span className="mb-1 block text-ink-500">{t.grades.term}</span>
        <select name="term" defaultValue={term} className={`${inputClass} w-40`}>
          <option value="1">{t.grades.terms["1"]}</option>
          <option value="2">{t.grades.terms["2"]}</option>
        </select>
      </label>
      <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
    </form>
  );
}
