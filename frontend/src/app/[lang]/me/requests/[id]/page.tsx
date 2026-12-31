import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { getDetail, getInfo, type Detail } from "@/lib/selfservice";
import { CreatedBanner } from "../../../created-banner";
import { ClockRecords, MePage, StateBadge, Summary } from "../../common";
import { ActionForm, DecideForm, RequestForm } from "../../forms";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Suspense>
      <Request dict={dict} locale={locale} params={params} />
    </Suspense>
  );
}

async function Request({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Promise<{ id: string }> }) {
  const t = dict.me;
  const id = Number((await params).id) || 0;
  return (
    <MePage dict={dict} locale={locale} path={`/me/requests/${id}`} active="home"
      load={async (key) => {
        const detail = await getDetail(key, locale, id);
        return { detail, types: detail.mine && detail.state === "returned" ? (await getInfo(key, locale)).types : [] };
      }}
      render={({ detail, types }) => (
        <>
          <Suspense><CreatedBanner template={t.sent} param="sent" /></Suspense>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{detail.type}</h2>
                <p className="text-sm text-ink-500"><bdi>{detail.employee}</bdi> · <bdi>{detail.name}</bdi></p>
                <Summary t={t} locale={locale} row={detail} />
              </div>
              <StateBadge t={t} state={detail.state} />
            </div>
            {detail.note && <p className="mt-3 text-sm">{detail.note}</p>}
            {detail.file_name && (
              <a href={`/${locale}/me/file/document/${detail.id}`} className="mt-2 inline-block text-sm font-semibold text-brand-700 underline"><bdi>{detail.file_name}</bdi></a>
            )}
            {detail.state === "approved" && detail.code.startsWith("cert_") && (
              <a href={`/${locale}/me/file/certificate/${detail.id}`} className="mt-3 inline-block rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white">{t.download}</a>
            )}
          </Card>
          {detail.overtime && <Overtime t={t} locale={locale} detail={detail} />}
          {detail.lines.length > 0 && <Expenses t={t} locale={locale} detail={detail} />}
          <Steps t={t} detail={detail} />
          {detail.can_decide && (
            <Card><DecideForm t={t} locale={locale} requestId={detail.id} canRefuse={detail.can_refuse} /></Card>
          )}
          {detail.mine && detail.state === "returned" && (
            <Card>
              <h2 className="mb-3 font-semibold">{t.correct}</h2>
              <RequestForm t={t} locale={locale} types={types} start={{
                id: detail.id, code: detail.code, date_from: detail.date_from ?? "", date_to: detail.date_to ?? "",
                event: detail.event, note: detail.note, lang: detail.lang, amount: detail.amount, months: detail.months, hour_from: detail.hour_from, hour_to: detail.hour_to, lines: detail.lines,
              }} />
            </Card>
          )}
          {detail.mine && (detail.state === "pending" || detail.state === "returned") && (
            <ActionForm t={t} locale={locale} op="cancel" hidden={{ request_id: detail.id }} label={t.cancel} variant="secondary" confirm={t.confirmCancel} />
          )}
          <Card>
            <h2 className="mb-2 font-semibold">{t.history}</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {detail.history.map((line, i) => (
                <li key={i}>
                  <bdi className="text-ink-500">{formatDate(line.at, locale)}</bdi> · {t.actions[line.action]} · <bdi>{line.who}</bdi>
                  {line.note && <p className="text-ink-500">«{line.note}»</p>}
                </li>
              ))}
            </ul>
          </Card>
        </>
      )} />
  );
}

const monthName = (value: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeMeta[locale].intl, { month: "long", year: "numeric", numberingSystem: "latn", timeZone: "UTC" })
    .format(new Date(`${value}-01T00:00:00Z`));

function Overtime({ t, locale, detail }: { t: Dictionary["me"]; locale: Locale; detail: Detail }) {
  const extra = detail.overtime!;
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-semibold">{t.overtimeTitle}</h2>
      <ul className="text-sm">
        {(["25", "50", "100"] as const).filter((rate) => extra.split[rate] > 0).map((rate) => (
          <li key={rate}>{t.overtimeRate.replace("{rate}", rate).replace("{count}", String(extra.split[rate]))}</li>
        ))}
      </ul>
      <ClockRecords t={t} clocked={extra.clocked} />
      {detail.state === "approved" && (
        <p className="text-sm text-ink-700">
          {extra.removed ? t.overtimeRemoved : !extra.month ? t.overtimeNext
            : (extra.paid ? t.overtimePaid : t.overtimeWith).replace("{month}", monthName(extra.month, locale))}
        </p>
      )}
    </Card>
  );
}

function Expenses({ t, locale, detail }: { t: Dictionary["me"]; locale: Locale; detail: Detail }) {
  const paid = detail.reimbursement;
  const month = paid?.month && monthName(paid.month, locale);
  return (
    <Card>
      <h2 className="mb-2 font-semibold">{t.expenses}</h2>
      <ul className="divide-y divide-sand-100 text-sm">
        {detail.lines.map((line) => (
          <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="flex flex-col">
              <span className="font-medium">{t.categories[line.category]} · <bdi>{formatMAD(line.amount, locale)}</bdi></span>
              <span className="text-ink-500"><bdi>{formatDate(line.date, locale)}</bdi>{line.note && <> · <bdi>{line.note}</bdi></>}</span>
            </span>
            {line.file_name && <a href={`/${locale}/me/file/expense/${line.id}`} className="font-semibold text-brand-700 underline">{t.receipt}</a>}
          </li>
        ))}
      </ul>
      {paid && (
        <p className="mt-3 text-sm text-ink-700">
          {!month ? t.reimburseNext : (paid.paid ? t.reimbursed : t.reimburseWith).replace("{month}", month)}
        </p>
      )}
    </Card>
  );
}

function Steps({ t, detail }: { t: Dictionary["me"]; detail: Detail }) {
  const mark = { done: "✓", pending: "●", waiting: "○" };
  return (
    <Card>
      <h2 className="mb-2 font-semibold">{t.chain}</h2>
      <ol className="flex flex-col gap-2 text-sm">
        {detail.steps.map((step, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden className={step.state === "done" ? "text-success-700" : step.state === "pending" ? "text-warning-700" : "text-sand-400"}>{mark[step.state]}</span>
            <span>
              <span className="font-medium">{t.approvers[step.kind]}</span>
              {step.who && <> · <bdi>{step.who}</bdi></>}
              {step.escalated && step.state === "pending" && <> · <span className="text-warning-700">{t.escalated}</span></>}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
