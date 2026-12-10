"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney, formatQty } from "@/lib/format";
import type { PosMethod } from "@/lib/pos";
import { addToCart, cartTotal, lineTotal, parseAmount, settle, type CartLine } from "@/lib/pos-query";
import { searchCatalog, searchCustomers, sell, type CatalogItem, type CustomerHit, type PosFormState } from "../actions";

/** The selling screen: find products, fill the cart, take cash (with change) or card, validate. */
export function Till({ t, locale, session, methods, initial, currency }: {
  t: Dictionary["pos"]; locale: Locale; session: number; methods: PosMethod[]; initial: CatalogItem[]; currency: string;
}) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(sell, {});
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CatalogItem[]>(initial);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [customer, setCustomer] = useState<CustomerHit | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerHits, setCustomerHits] = useState<CustomerHit[]>([]);
  const [invoice, setInvoice] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const money = (n: number) => formatMoney(n, currency, locale);

  useEffect(() => {
    const q = query.trim();
    const timer = setTimeout(async () => setItems(await searchCatalog(locale, session, q)), q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [query, locale, session]);

  useEffect(() => {
    const q = customerQuery.trim();
    if (customer || q.length < 2) return;
    const timer = setTimeout(async () => setCustomerHits(await searchCustomers(locale, session, q)), 250);
    return () => clearTimeout(timer);
  }, [customerQuery, customer, locale, session]);

  const total = cartTotal(cart);
  const payments = methods.map((m) => ({ methodId: m.id, type: m.type, amount: parseAmount(amounts[m.id]) || 0 }));
  const s = settle(total, payments);
  const known = t.errors as Record<string, string>;

  const add = (p: CatalogItem) => setCart((c) => addToCart(c, p));
  const setLine = (i: number, patch: Partial<CartLine>) => setCart((c) => c.map((l, j) => (j === i ? { ...l, ...patch } : l)).filter((l) => l.qty > 0));
  const fill = (m: PosMethod) => {
    const others = payments.filter((p) => p.methodId !== m.id).reduce((acc, p) => acc + p.amount, 0);
    setAmounts((a) => ({ ...a, [m.id]: String(Math.max(Math.round((total - others) * 100) / 100, 0)) }));
  };

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="flex flex-col gap-4 xl:col-span-3">
        <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (items.length === 1 || items[0]?.barcode === query.trim()) { add(items[0]); setQuery(""); } } }}
          placeholder={t.search} aria-label={t.search} className={`${inputClass} text-base`} />
        {items.length === 0 ? <p className="py-10 text-center text-sm text-ink-500">{t.noProducts}</p> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {items.map((p) => (
              <button key={p.id} type="button" onClick={() => { add(p); searchRef.current?.focus(); }}
                className="flex min-h-28 flex-col justify-between rounded-card bg-white p-3 text-start ring-1 ring-sand-200 transition hover:ring-brand-600">
                <span className="text-sm font-semibold leading-snug">{p.name}</span>
                <span className="mt-2 flex items-end justify-between gap-2">
                  <span className="text-xs text-ink-500">{p.code && <bdi>{p.code}</bdi>}{p.qty !== null && <span className={`block ${p.qty <= 0 ? "text-danger-700" : ""}`}>{t.inStock.replace("{qty}", formatQty(p.qty, locale))}</span>}</span>
                  <span className="font-bold tabular-nums text-brand-700"><bdi>{money(p.price)}</bdi></span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <form action={action} className="xl:col-span-2">
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="session" value={session} />
        <input type="hidden" name="lines" value={JSON.stringify(cart)} />
        <input type="hidden" name="payments" value={JSON.stringify(payments)} />
        <input type="hidden" name="partner" value={customer?.id ?? ""} />
        <input type="hidden" name="invoice" value={invoice && customer ? "1" : ""} />
        <Card className="flex flex-col gap-4">
          <h2 className="font-semibold">{t.cart}</h2>
          {cart.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">{t.emptyCart}</p> : (
            <ul className="flex flex-col divide-y divide-sand-100">
              {cart.map((l, i) => (
                <li key={l.productId} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium">{l.name}</span>
                    <span className="font-semibold tabular-nums"><bdi>{money(lineTotal(l))}</bdi></span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                    <button type="button" aria-label={t.less} onClick={() => setLine(i, { qty: l.qty - 1 })} className="size-7 rounded-lg ring-1 ring-sand-200 hover:bg-sand-100">−</button>
                    <input inputMode="decimal" dir="ltr" value={l.qty} aria-label={t.qty}
                      onChange={(e) => { const q = parseAmount(e.target.value); setLine(i, { qty: Number.isFinite(q) ? q : 0 }); }}
                      className="w-14 rounded-lg px-2 py-1 text-center text-sm ring-1 ring-sand-200" />
                    <button type="button" aria-label={t.more} onClick={() => setLine(i, { qty: l.qty + 1 })} className="size-7 rounded-lg ring-1 ring-sand-200 hover:bg-sand-100">+</button>
                    <span>× <bdi>{money(l.price)}</bdi></span>
                    <label className="ms-auto flex items-center gap-1">{t.discount}
                      <input inputMode="decimal" dir="ltr" value={l.discount || ""} placeholder="0"
                        onChange={(e) => { const d = parseAmount(e.target.value); setLine(i, { discount: Number.isFinite(d) ? Math.min(Math.max(d, 0), 100) : 0 }); }}
                        className="w-12 rounded-lg px-2 py-1 text-center text-sm ring-1 ring-sand-200" />%</label>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2 border-t border-sand-200 pt-3">
            {customer ? (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-sand-50 px-3 py-2 text-sm">
                <span><span className="font-medium">{customer.name}</span>{customer.ice && <span className="block text-xs text-ink-500" dir="ltr">ICE {customer.ice}</span>}</span>
                <button type="button" onClick={() => { setCustomer(null); setInvoice(false); setCustomerQuery(""); setCustomerHits([]); }} className="text-xs text-danger-700 hover:underline">{t.removeCustomer}</button>
              </div>
            ) : (
              <div className="relative">
                <input value={customerQuery} onChange={(e) => { setCustomerQuery(e.target.value); if (e.target.value.trim().length < 2) setCustomerHits([]); }}
                  placeholder={t.customerSearch} aria-label={t.customer} className={inputClass} />
                {customerHits.length > 0 && (
                  <ul role="listbox" className="absolute z-20 mt-1 w-full rounded-xl bg-white p-1 shadow-lg ring-1 ring-sand-200">
                    {customerHits.map((c) => (
                      <li key={c.id} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); setCustomer(c); setCustomerHits([]); }}
                        className="cursor-pointer rounded-lg px-3 py-2 text-sm hover:bg-sand-100">
                        {c.name}<span className="ms-2 text-xs text-ink-500">{[c.ice && `ICE ${c.ice}`, c.city].filter(Boolean).join(" · ")}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <label className={`flex items-center gap-2 text-sm ${customer ? "" : "opacity-50"}`}>
              <input type="checkbox" checked={invoice && !!customer} disabled={!customer} onChange={(e) => setInvoice(e.target.checked)} className="size-4 accent-brand-600" />
              {t.invoiceToo}
            </label>
          </div>
          <div className="flex items-center justify-between border-t border-sand-200 pt-3 text-lg font-bold">
            <span>{t.total}</span><span className="tabular-nums"><bdi>{money(total)}</bdi></span>
          </div>
          <div className="flex flex-col gap-2">
            {methods.map((m) => (
              <div key={m.id} className="flex items-center gap-2">
                <span className="w-28 text-sm font-medium">{m.type === "cash" ? t.cash : m.name}</span>
                <input inputMode="decimal" dir="ltr" value={amounts[m.id] ?? ""} placeholder="0" aria-label={m.type === "cash" ? t.cash : m.name} data-pay={m.type}
                  onChange={(e) => setAmounts((a) => ({ ...a, [m.id]: e.target.value }))} className={`${inputClass} flex-1`} />
                <button type="button" onClick={() => fill(m)} disabled={total <= 0}
                  className="rounded-xl px-3 py-2 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">{t.exact}</button>
              </div>
            ))}
          </div>
          <dl className="grid grid-cols-2 gap-1 text-sm">
            <dt className="text-ink-500">{t.due}</dt><dd className={`text-end font-semibold tabular-nums ${s.due > 0 ? "text-danger-700" : ""}`}><bdi>{money(s.due)}</bdi></dd>
            <dt className="text-ink-500">{t.change}</dt><dd className="text-end text-lg font-bold tabular-nums text-success-700"><bdi>{money(s.change)}</bdi></dd>
          </dl>
          {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
          <Button disabled={pending || !s.ok} className="py-3 text-base">{pending ? t.working : t.validate}</Button>
          {cart.length > 0 && (
            <button type="button" onClick={() => { setCart([]); setAmounts({}); setCustomer(null); setInvoice(false); }} className="text-sm text-danger-700 hover:underline">{t.clear}</button>
          )}
        </Card>
      </form>
    </div>
  );
}
