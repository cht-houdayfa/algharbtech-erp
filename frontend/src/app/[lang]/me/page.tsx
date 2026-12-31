import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { localeMeta } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { getInfo } from "@/lib/selfservice";
import { MePage, StateBadge, Summary } from "./common";
import { RequestForm } from "./forms";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** An employee's requests, leave balance and payslips. */
export default async function Page() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.me;
  const month = (value: string) => new Intl.DateTimeFormat(localeMeta[locale].intl, { month: "long", year: "numeric", numberingSystem: "latn", timeZone: "UTC" })
    .format(new Date(`${value}-01T00:00:00Z`));
  return (
    <MePage dict={dict} locale={locale} path="/me" active="home" load={(key) => getInfo(key, locale)} render={(info) => (
      <>
        {info.to_approve > 0 && (
          <Link href={`/${locale}/me/approvals`} className="rounded-card bg-warning-100 p-4 text-sm font-semibold text-warning-700">
            {t.waitingForYou.replace("{count}", String(info.to_approve))}
          </Link>
        )}
        {!info.employee ? <Card><p className="text-sm text-ink-500">{t.noEmployee}</p></Card> : (
          <>
            <Card>
              <p className="font-semibold"><bdi>{info.employee.name}</bdi></p>
              <p className="text-sm text-ink-500"><bdi>{[info.employee.job, info.employee.company].filter(Boolean).join(" · ")}</bdi></p>
              {info.balance && (
                <div className="mt-3">
                  <p className="text-sm text-ink-500">{t.balance}</p>
                  <p className="text-3xl font-bold tabular-nums text-brand-700"><bdi>{info.balance.balance}</bdi></p>
                  <p className="text-xs text-ink-500">
                    {info.balance.since ? t.balanceDetail.replace("{annual}", String(info.balance.annual)).replace("{taken}", String(info.balance.taken)).replace("{pending}", String(info.balance.pending)) : t.noHireDate}
                  </p>
                </div>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">{t.newRequest}</h2>
              <RequestForm t={t} locale={locale} types={info.types} limits={info.limits} />
            </Card>
            <Card>
              <h2 className="mb-2 font-semibold">{t.myRequests}</h2>
              {info.requests.length === 0 ? <p className="text-sm text-ink-500">{t.noRequests}</p> : (
                <ul className="divide-y divide-sand-100">
                  {info.requests.map((row) => (
                    <li key={row.id}>
                      <Link href={`/${locale}/me/requests/${row.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <span className="flex flex-col"><span className="font-medium">{row.type}</span><Summary t={t} locale={locale} row={row} /></span>
                        <StateBadge t={t} state={row.state} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {info.advances.length > 0 && (
              <Card>
                <h2 className="mb-2 font-semibold">{t.advances}</h2>
                <ul className="divide-y divide-sand-100">
                  {info.advances.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="flex flex-col">
                        <span className="font-medium">{dict.payrollExtra.advanceKinds[a.kind]} · <bdi>{formatMAD(a.amount, locale)}</bdi></span>
                        <span className="text-ink-500"><bdi>{formatDate(a.date, locale)}</bdi> · <bdi>{t.perMonth.replace("{amount}", formatMAD(a.installment, locale))}</bdi></span>
                      </span>
                      <Badge tone={a.state === "done" ? "success" : "brand"}>
                        {a.state === "done" ? t.repaidFull : t.remaining.replace("{amount}", formatMAD(a.remaining, locale))}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <Card>
              <h2 className="mb-2 font-semibold">{t.payslips}</h2>
              {info.payslips.length === 0 ? <p className="text-sm text-ink-500">{t.noPayslips}</p> : (
                <ul className="divide-y divide-sand-100">
                  {info.payslips.map((slip) => (
                    <li key={slip.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span>{month(slip.month)}</span>
                      <span className="flex items-center gap-3">
                        <bdi className="tabular-nums">{formatMAD(slip.net, locale)}</bdi>
                        <a href={`/${locale}/me/file/payslip/${slip.id}`} className="font-semibold text-brand-700">PDF</a>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </>
    )} />
  );
}
