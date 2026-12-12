import type { Dictionary } from "@/i18n/dictionaries";
import type { CompEvidence, Named } from "@/lib/school";

/** What the teacher has on each pupil this term in the subject, beside the marks: the lesson observations and the
 * competencies' mastery. Evidence only: no mark is suggested. */
export function EvidenceCard({ t, evidence, pupils }: { t: Dictionary["teacher"]["evidence"]; evidence: CompEvidence; pupils: Named[] }) {
  const rows = new Map(evidence.pupils.map((p) => [p.id, p]));
  const cats = evidence.categories;
  return (
    <details className="mt-4 rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
      <summary className="cursor-pointer text-sm font-semibold">{t.title}</summary>
      <p className="mb-3 mt-1 text-xs text-ink-500">{t.intro}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 text-start font-medium">{t.pupil}</th>
              {cats.map((c) => <th key={c.id} title={c.name} className="px-1 py-2 text-center font-medium"><span aria-hidden>{c.icon}</span><span className="sr-only">{c.name}</span></th>)}
              {evidence.competencies > 0 && <th className="px-2 py-2 text-center font-medium">{t.mastery}</th>}
            </tr>
          </thead>
          <tbody>
            {pupils.map((p) => {
              const r = rows.get(p.id);
              return (
                <tr key={p.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-1.5">{p.name}</td>
                  {cats.map((c) => {
                    const n = r?.observations[String(c.id)] ?? 0;
                    return <td key={c.id} className={`px-1 py-1.5 text-center tabular-nums ${n ? "" : "text-ink-500/50"}`}>{n || "·"}</td>;
                  })}
                  {evidence.competencies > 0 && (
                    <td className="px-2 py-1.5 text-center text-xs tabular-nums" dir="ltr">
                      <span className="text-success-700">{r?.mastery["3"] ?? 0}</span> / <span className="text-brand-700">{r?.mastery["2"] ?? 0}</span> / <span className="text-warning-700">{r?.mastery["1"] ?? 0}</span>
                      <span className="text-ink-500"> ({evidence.competencies})</span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {evidence.competencies > 0 && <p className="mt-2 text-xs text-ink-500">{t.masteryKey}</p>}
    </details>
  );
}
