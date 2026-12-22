import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Owed } from "@/lib/school";

/** What a family still owes, by pupil and fee, with the invoices behind each amount. */
export function OwedTable({ t, owed, money }: { t: Dictionary["school"]; owed: Owed[]; money: (n: number) => ReactNode }) {
  const pupils = [...new Set(owed.map((o) => o.student))];
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-ink-500">
          <tr className="border-b border-sand-200">
            <th className="py-2 text-start font-medium">{t.pay.pupil}</th>
            <th className="py-2 text-start font-medium">{t.pay.fee}</th>
            <th className="py-2 text-end font-medium">{t.pay.due}</th>
          </tr>
        </thead>
        <tbody>
          {pupils.map((pupil) => {
            const rows = owed.filter((o) => o.student === pupil);
            return rows.map((o, i) => (
              <tr key={`${o.student_id}-${o.kind}`} className={i === rows.length - 1 ? "border-b border-sand-100 last:border-0" : ""}>
                <td className="py-2 pe-3 align-top font-medium">{i === 0 ? (pupil || t.pay.otherFees) : ""}</td>
                <td className="py-2">{o.label}
                  <span className="block text-xs text-ink-500">{o.lines.map((l) => l.invoice).filter((x, j, a) => a.indexOf(x) === j).join(", ")}</span></td>
                <td className="whitespace-nowrap py-2 ps-3 text-end font-semibold tabular-nums">{money(o.residual)}</td>
              </tr>
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}
