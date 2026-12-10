import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { listOperations } from "@/lib/operations";
import { OPERATION_STATUSES, operationsPath, parseStatus, type OperationKind } from "@/lib/operations-query";
import { requireSession } from "@/lib/session";
import { OperationBadge } from "./operations/operation-badge";

type Search = Promise<Record<string, string | string[] | undefined>>;

function href(base: string, status: string, q: string, page = 1) {
  const sp = new URLSearchParams();
  if (status !== "todo") sp.set("status", status);
  if (q.trim()) sp.set("q", q.trim());
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

/** List of receipts, deliveries or transfers: to do, done or all, searched by number, order or partner. */
export async function OperationsList({ dict, locale, kind, searchParams }: { dict: Dictionary; locale: Locale; kind: OperationKind; searchParams: Search }) {
  const t = dict.operations;
  const sp = await searchParams;
  const status = parseStatus(sp.status);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await listOperations(locale, session?.key ?? null, kind, status, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}${operationsPath(kind)}`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const k = t.kinds[kind];
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={k.title} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {OPERATION_STATUSES.map((s) => (
            <Link key={s} href={href(base, s, q)} aria-current={s === status ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${s === status ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
              {t.statuses[s]}{s === "todo" && data.waiting[kind] ? ` (${data.waiting[kind]})` : ""}
            </Link>
          ))}
        </nav>
        <form action={base} className="flex gap-2">
          {status !== "todo" && <input type="hidden" name="status" value={status} />}
          <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      <p className="mb-3 flex items-center gap-3 text-sm text-ink-500">
        <span>{t.count.replace("{count}", String(data.total))}</span>
        {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
      </p>
      {data.rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-500">{status === "todo" ? k.emptyTodo : t.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 pe-4 text-start font-medium">{t.number}</th>
                <th className="py-2 pe-4 text-start font-medium">{k.partner}</th>
                <th className="py-2 pe-4 text-start font-medium">{kind === "internal" ? dict.warehouses.note : t.origin}</th>
                <th className="py-2 pe-4 text-start font-medium">{status === "done" ? t.doneAt : t.scheduled}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.lines}</th>
                <th className="py-2 text-start font-medium">{t.status}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const when = r.state === "done" ? r.done_at : r.scheduled;
                return (
                  <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                    <td className="py-3 pe-4">
                      <Link href={`/${locale}/inventory/operations/${r.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{r.name}</bdi></Link>
                      {r.backorder_of && <span className="block text-xs text-ink-500">{t.backorderOf.replace("{name}", r.backorder_of.name)}</span>}
                      {r.return_of && <span className="block text-xs text-warning-700">{t.returnOf.replace("{name}", r.return_of.name)}</span>}
                    </td>
                    <td className="py-3 pe-4">
                      {kind === "internal" ? <>{r.warehouse || "—"} <span aria-hidden>→</span> {r.to_warehouse || "—"}</> : r.partner || "—"}
                    </td>
                    <td className="py-3 pe-4"><bdi>{r.origin || "—"}</bdi></td>
                    <td className="whitespace-nowrap py-3 pe-4">{when ? formatDate(when.slice(0, 10), locale) : "—"}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{r.line_count}</td>
                    <td className="py-3"><OperationBadge t={t} state={r.state} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(base, status, q, page - 1)} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.stock.previous}</Link> : <span />}
          <span className="text-ink-500">{dict.stock.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
          {page < pages ? <Link href={href(base, status, q, page + 1)} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.stock.next}</Link> : <span />}
        </nav>
      )}
    </Card>
  );
}
