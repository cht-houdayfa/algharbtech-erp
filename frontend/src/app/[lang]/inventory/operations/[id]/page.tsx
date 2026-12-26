import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getOperation } from "@/lib/operations";
import { creditNotePath, operationsPath } from "@/lib/operations-query";
import { requireSession } from "@/lib/session";
import { OperationBadge } from "../operation-badge";
import { CancelButton, CreditNoteButton, DoneBanner, ReturnForm, ValidateForm } from "../operation-forms";

type Params = Promise<{ id: string }>;

export default async function OperationPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/receipts">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  const t = dict.operations;
  const w = dict.warehouses;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const session = odooConfigured() ? await requireSession(locale) : null;
  let op;
  try {
    op = await getOperation(locale, session?.key ?? null, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  if (!op) notFound();
  const k = t.kinds[op.kind];
  const open = op.state !== "done" && op.state !== "cancel";
  const when = op.state === "done" ? op.done_at : op.scheduled;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <InventoryTabs dict={dict} locale={locale} active={op.kind === "incoming" ? "receipts" : op.kind === "outgoing" ? "deliveries" : "transfers"} />
        <Link href={`/${locale}${operationsPath(op.kind)}`} className="text-sm text-brand-700 hover:underline">{k.back}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold"><bdi>{op.name}</bdi></h1>
          <OperationBadge t={t} state={op.state} />
          {op.state === "done" && op.source === "odoo" && (
            <a href={`/${locale}/inventory/operations/${op.id}/pdf`} className="ms-auto rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
              {k.pdf}
            </a>
          )}
        </div>
      </div>
      <Suspense><DoneBanner t={t} /></Suspense>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
        <Card>
          {open && op.can_validate ? (
            <ValidateForm t={t} locale={locale} id={op.id} kind={op.kind} lines={op.lines} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.expected}</th>
                    <th className="py-2 text-end font-medium">{k.qtyDone}</th>
                  </tr>
                </thead>
                <tbody>
                  {op.lines.map((l) => (
                    <tr key={l.move_id} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4">
                        {l.product}
                        {l.lots.length > 0 && (
                          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                            {l.lots.map((lot) => (
                              <li key={lot.lot_id}>
                                <bdi dir="ltr" className="font-semibold text-ink-700">{lot.name}</bdi> · {formatQty(lot.qty, locale)}
                                {lot.expiry && <> · {t.lots.expiry} {formatDate(lot.expiry.slice(0, 10), locale)}</>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatQty(l.ordered, locale)} {l.uom}</bdi></td>
                      <td className="py-3 text-end font-semibold tabular-nums"><bdi>{formatQty(l.done, locale)} {l.uom}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {open && !op.can_validate && <p className="mt-3 text-sm text-ink-500">{t.noValidate}</p>}
        </Card>
        {op.can_return && (
          <Card>
            <h2 className="mb-2 font-semibold">{k.returnTitle}</h2>
            <ReturnForm t={t} locale={locale} id={op.id} kind={op.kind} lines={op.lines} />
          </Card>
        )}
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <dl className="flex flex-col gap-3 text-sm">
              {op.kind === "internal" ? (
                <>
                  <div className="flex justify-between gap-3"><dt className="text-ink-500">{t.fromWarehouse}</dt><dd className="text-end font-medium">{op.warehouse || "—"}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-500">{t.toWarehouse}</dt><dd className="text-end font-medium">{op.to_warehouse || "—"}</dd></div>
                </>
              ) : (
                <div className="flex justify-between gap-3"><dt className="text-ink-500">{op.return_of ? t.partner : k.partner}</dt><dd className="text-end font-medium">{op.partner || "—"}</dd></div>
              )}
              {op.kind !== "internal" && op.warehouse && (
                <div className="flex justify-between gap-3"><dt className="text-ink-500">{t.warehouse}</dt><dd className="text-end font-medium">{op.warehouse}</dd></div>
              )}
              <div className="flex justify-between gap-3"><dt className="text-ink-500">{op.kind === "internal" ? w.note : t.origin}</dt><dd className="font-medium"><bdi>{op.origin || "—"}</bdi></dd></div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-500">{op.state === "done" ? t.doneAt : t.scheduled}</dt>
                <dd className="font-medium">{when ? formatDate(when.slice(0, 10), locale) : "—"}</dd>
              </div>
              {op.backorder_of && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.backorderOfLabel}</dt>
                  <dd><Link href={`/${locale}/inventory/operations/${op.backorder_of.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{op.backorder_of.name}</bdi></Link></dd>
                </div>
              )}
              {op.return_of && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.returnOfLabel}</dt>
                  <dd><Link href={`/${locale}/inventory/operations/${op.return_of.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{op.return_of.name}</bdi></Link></dd>
                </div>
              )}
              {op.returns.map((r) => (
                <div key={r.id} className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.returnLabel}</dt>
                  <dd><Link href={`/${locale}/inventory/operations/${r.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{r.name}</bdi></Link></dd>
                </div>
              ))}
              {op.credit_note && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.creditNoteLabel}</dt>
                  <dd><Link href={`/${locale}${creditNotePath(op.credit_note)}`} className="font-medium text-brand-700 hover:underline"><bdi>{op.credit_note.name || t.creditNoteDraft}</bdi></Link></dd>
                </div>
              )}
              {op.backorders.map((b) => (
                <div key={b.id} className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.backorder}</dt>
                  <dd className="flex items-center gap-2">
                    <Link href={`/${locale}/inventory/operations/${b.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{b.name}</bdi></Link>
                    <OperationBadge t={t} state={b.state} />
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          {op.can_credit_note && (
            <Card>
              <h2 className="mb-1 font-semibold">{t.creditNoteTitle}</h2>
              <p className="mb-3 text-xs text-ink-500">{k.creditNoteHelp}</p>
              <CreditNoteButton t={t} locale={locale} id={op.id} kind={op.kind} />
            </Card>
          )}
          {open && op.can_validate && (
            <Card>
              <h2 className="mb-1 font-semibold">{k.cancelTitle}</h2>
              <p className="mb-3 text-xs text-ink-500">{k.cancelHelp}</p>
              <CancelButton t={t} locale={locale} id={op.id} label={k.cancel} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
