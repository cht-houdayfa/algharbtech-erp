import { budgetUse, formatHours } from "@/lib/project-query";

/** Hours spent against the budget of hours, as a bar (red once over budget). */
export function BudgetBar({ spent, allocated, label }: { spent: number; allocated: number; label: string }) {
  const use = budgetUse(spent, allocated);
  return (
    <div>
      <p className="mb-1 flex justify-between text-xs text-ink-500">
        <span>{label.split(/(\{spent\}|\{allocated\})/).map((part, i) =>
          part === "{spent}" ? <bdi key={i} dir="ltr">{formatHours(spent)}</bdi>
            : part === "{allocated}" ? <bdi key={i} dir="ltr">{allocated ? formatHours(allocated) : "—"}</bdi> : part)}</span>
        {use.share !== null && <span className={use.over ? "font-semibold text-danger-700" : ""} dir="ltr">{Math.round(use.share * 100)} %</span>}
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-sand-100">
        {use.share !== null && <div className={`h-full rounded-full ${use.over ? "bg-danger-700" : "bg-brand-600"}`} style={{ width: `${Math.min(use.share, 1) * 100}%` }} />}
      </div>
    </div>
  );
}
