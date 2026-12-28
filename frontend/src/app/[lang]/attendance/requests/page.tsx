import { Badge, Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getCorrections } from "@/lib/attendance";
import { ActionForm } from "../forms";
import { AttendancePage } from "../guard";

export default async function AttendanceRequestsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  return (
    <AttendancePage dict={dict} locale={locale} tab="requests" path="/attendance/requests"
      load={(key) => getCorrections(key, locale)}
      render={({ rows }) => (
        <Card>
          {rows.length === 0 ? <p className="text-sm text-ink-500">{t.correction.none}</p> : (
            <ul className="divide-y divide-sand-100">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="font-semibold">{r.employee}</span>
                  <span>{t.correction.kinds[r.kind]} <bdi dir="ltr">{r.at}</bdi> {r.direction && t[r.direction]}</span>
                  <span className="text-ink-500">{r.reason} · {r.requested_by}{r.decided_by && ` → ${r.decided_by}`}</span>
                  <span className="ms-auto flex flex-wrap gap-2">
                    {r.state === "requested" ? (
                      <>
                        <ActionForm t={t} locale={locale} op="decide" hidden={{ correction_id: r.id, approve: "1" }} label={t.correction.approve} />
                        <ActionForm t={t} locale={locale} op="decide" hidden={{ correction_id: r.id, approve: "0" }} label={t.correction.reject} variant="secondary" />
                      </>
                    ) : <Badge tone={r.state === "approved" ? "success" : "neutral"}>{t.correction.states[r.state]}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )} />
  );
}
