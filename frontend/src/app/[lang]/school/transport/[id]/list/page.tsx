import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getRoute } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { PrintButton } from "../../../../pos/print-button";

type Params = Promise<{ id: string }>;

/** The driver's list of a route: pupils by stop with the times and parents' phones, on one A4 page. */
export default async function RouteListPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 px-4 py-8 print:bg-white print:p-0">
      <Suspense fallback={<div className="mx-auto h-96 max-w-3xl animate-pulse rounded-card bg-sand-100" />}>
        <Sheet dict={dict} locale={locale} params={params} />
      </Suspense>
    </main>
  );
}

async function Sheet({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.school;
  const k = t.transport;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let r;
  try {
    r = await getRoute(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  const today = new Date().toISOString().slice(0, 10);
  const rows = [...r.stops.map((s) => ({ id: s.id as number | null, name: s.name, pickup: s.pickup, dropoff: s.dropoff })),
    { id: null, name: k.noStop, pickup: "", dropoff: "" }]
    .map((s) => ({ ...s, pupils: r.pupils.filter((p) => (p.stop_id ?? null) === s.id) }))
    .filter((s) => s.pupils.length > 0 || s.id !== null);
  return (
    <>
      <div className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/${locale}/school/transport/${r.id}`} className="text-sm text-brand-700 hover:underline">{k.backToRoute}</Link>
        <PrintButton label={k.print} />
      </div>
      <article className="mx-auto w-full max-w-3xl bg-white p-8 text-sm text-ink-900 shadow-sm ring-1 ring-sand-200 print:max-w-none print:p-0 print:shadow-none print:ring-0">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-2 border-b border-ink-900 pb-3">
          <div>
            <p className="text-xs text-ink-500"><bdi>{r.school}</bdi></p>
            <h1 className="text-xl font-bold">{k.listTitle} · <bdi>{r.name}</bdi></h1>
            <p className="mt-1 text-xs">
              {r.bus ? <><bdi>{r.bus.name}</bdi>{r.bus.plate && <> · <span dir="ltr">{r.bus.plate}</span></>}
                {r.bus.driver && <> · {k.driver}: <bdi>{r.bus.driver}</bdi></>}
                {r.bus.driver_phone && <> · <span dir="ltr">{r.bus.driver_phone}</span></>}
                {r.bus.attendant && <> · {k.attendant}: <bdi>{r.bus.attendant}</bdi></>}</> : k.noBus}
            </p>
          </div>
          <p className="text-xs"><bdi>{formatDate(today, locale)}</bdi> · {k.ridersN.replace("{n}", String(r.riders))}</p>
        </header>
        <table className="w-full border-collapse text-start">
          <thead>
            <tr className="border-b border-ink-300 text-xs text-ink-500">
              <th className="py-1.5 text-start font-medium">#</th>
              <th className="py-1.5 text-start font-medium">{k.pupil}</th>
              <th className="py-1.5 text-start font-medium">{t.students.class}</th>
              <th className="py-1.5 text-start font-medium">{k.parent}</th>
              <th className="py-1.5 text-start font-medium">{k.phone}</th>
              <th className="w-12 py-1.5 text-center font-medium">{k.morning}</th>
              <th className="w-12 py-1.5 text-center font-medium">{k.evening}</th>
            </tr>
          </thead>
          {rows.map((s, i) => (
            <tbody key={s.id ?? "none"} className="break-inside-avoid">
              <tr className="bg-sand-100 print:bg-sand-100">
                <td colSpan={7} className="px-2 py-1.5 font-semibold">
                  {s.id !== null && <>{i + 1}. </>}<bdi>{s.name}</bdi>
                  {s.pickup && <span className="ms-3 text-xs font-normal">{k.pickup} <span dir="ltr">{s.pickup}</span></span>}
                  {s.dropoff && <span className="ms-3 text-xs font-normal">{k.dropoff} <span dir="ltr">{s.dropoff}</span></span>}
                </td>
              </tr>
              {s.pupils.map((p, j) => (
                <tr key={p.id} className="border-b border-sand-200">
                  <td className="py-1.5 pe-2 text-ink-500">{j + 1}</td>
                  <td className="py-1.5 pe-2 font-medium"><bdi>{p.name}</bdi></td>
                  <td className="py-1.5 pe-2"><bdi>{p.class_name}</bdi></td>
                  <td className="py-1.5 pe-2"><bdi>{p.guardian_name}</bdi></td>
                  <td className="py-1.5 pe-2"><span dir="ltr">{p.guardian_phone}</span></td>
                  <td className="py-1.5 text-center"><span className="inline-block size-4 border border-ink-500" /></td>
                  <td className="py-1.5 text-center"><span className="inline-block size-4 border border-ink-500" /></td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <p className="mt-6 text-xs text-ink-500">{k.listFoot}</p>
      </article>
    </>
  );
}
