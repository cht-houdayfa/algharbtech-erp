"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { BarcodeScan, type ScanResult } from "@/components/barcode-scan";
import { Button, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { barcodeVariants } from "@/lib/barcode";
import { formatMoney, formatQty } from "@/lib/format";
import { productImage } from "@/lib/product-image";
import type { PosMethod } from "@/lib/pos";
import { addToCart, cartTotal, lineTotal, parseAmount, pickScanned, settle, stepQty, type CartLine } from "@/lib/pos-query";
import { createCustomer, searchCatalog, searchCustomers, sell, type CatalogItem, type CustomerHit, type PosFormState } from "../actions";

/** The selling screen: find products, fill the cart, take cash (with change) or card, validate. */
export function Till({ t, scanText, locale, session, methods, initial, categories, currency }: {
  t: Dictionary["pos"]; scanText: Dictionary["scan"]; locale: Locale; session: number; methods: PosMethod[]; initial: CatalogItem[]; categories: { id: number; name: string }[]; currency: string;
}) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(sell, {});
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CatalogItem[]>(initial);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [customer, setCustomer] = useState<CustomerHit | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerHits, setCustomerHits] = useState<CustomerHit[]>([]);
  const [category, setCategory] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const money = (n: number) => formatMoney(n, currency, locale);

  useEffect(() => {
    const q = query.trim();
    let current = true; // a slow answer must not replace a newer one
    const timer = setTimeout(async () => {
      const found = await searchCatalog(locale, session, q, category);
      if (current) setItems(found);
    }, q ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [query, category, locale, session]);

  useEffect(() => {
    const q = customerQuery.trim();
    if (customer || q.length < 2) return;
    const timer = setTimeout(async () => setCustomerHits(await searchCustomers(locale, session, q)), 250);
    return () => clearTimeout(timer);
  }, [customerQuery, customer, locale, session]);

  const total = cartTotal(cart);
  // The customer's account is only offered once we know whose it is.
  const usable = methods.filter((m) => m.type !== "pay_later" || customer);
  const payments = usable.map((m) => ({ methodId: m.id, type: m.type, amount: parseAmount(amounts[m.id]) || 0 }));
  const s = settle(total, payments);
  const known = t.errors as Record<string, string>;

  /** Enter, or a scanner (which types the code and Enter at once, before the list has followed). */
  const scan = async () => {
    const q = query.trim();
    if (!q) return;
    const hit = items.find((p) => p.barcode && p.barcode === q) ?? pickScanned(await searchCatalog(locale, session, q), q);
    if (!hit) return;
    add(hit);
    // Keep what a fast scanner has typed since for the next article.
    setQuery((now) => (now.trim() === q ? "" : now.startsWith(q) ? now.slice(q.length) : now));
  };
  const add = (p: CatalogItem) => setCart((c) => addToCart(c, p));
  /** A barcode read by the camera: only its exact article, never a look-alike. */
  const scanned = async (code: string): Promise<ScanResult> => {
    try {
      for (const variant of barcodeVariants(code)) {
        const hit = items.find((p) => p.barcode === variant) ?? (await searchCatalog(locale, session, variant)).find((p) => p.barcode === variant);
        if (!hit) continue;
        add(hit);
        return { ok: true, message: scanText.added.replace("{name}", hit.name).replace("{total}", money(cartTotal(addToCart(cart, hit)))) };
      }
    } catch {
      return { ok: false, message: scanText.offline };
    }
    return { ok: false, message: scanText.unknown.replace("{code}", code) };
  };
  const setLine = (i: number, patch: Partial<CartLine>) => setCart((c) => c.map((l, j) => (j === i ? { ...l, ...patch } : l)).filter((l) => l.qty > 0));
  const label = (m: PosMethod) => (m.type === "cash" ? t.cash : m.type === "pay_later" ? t.credit.method : m.name);
  const fill = (m: PosMethod) => {
    const others = payments.filter((p) => p.methodId !== m.id).reduce((acc, p) => acc + p.amount, 0);
    setAmounts((a) => ({ ...a, [m.id]: String(Math.max(Math.round((total - others) * 100) / 100, 0)) }));
  };

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="flex flex-col gap-4 xl:col-span-3">
        <div className="flex gap-2">
          <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void scan(); } }}
            placeholder={t.search} aria-label={t.search} className={`${inputClass} text-base`} />
          <BarcodeScan t={scanText} onCode={scanned} keepOpen />
        </div>
        {categories.length > 0 && (
          <div role="group" aria-label={t.categories} className="-m-1 flex gap-2 overflow-x-auto p-1">
            {[{ id: null, name: t.allCategories }, ...categories].map((c) => (
              <button key={c.id ?? 0} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${category === c.id ? "bg-brand-600 text-white" : "bg-white ring-1 ring-sand-200 hover:bg-sand-100"}`}>{c.name}</button>
            ))}
          </div>
        )}
        {items.length === 0 ? <p className="py-10 text-center text-sm text-ink-500">{t.noProducts}</p> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {items.map((p) => (
              <button key={p.id} type="button" onClick={() => { add(p); searchRef.current?.focus(); }}
                className="flex min-h-28 flex-col justify-between rounded-card bg-white p-3 text-start ring-1 ring-sand-200 transition hover:ring-brand-600">
                {/* eslint-disable-next-line @next/next/no-img-element -- a private picture, read as the signed-in user */}
                {p.image && <img src={productImage(locale, p.id, p.image)} alt="" loading="lazy" className="mb-2 h-20 w-full object-contain" />}
                <span className="text-sm font-semibold leading-snug">{p.name}</span>
                <span className="mt-2 flex items-end justify-between gap-2">
                  <span className="text-xs text-ink-500">{p.code && <bdi>{p.code}</bdi>}{p.qty !== null && <span className={`block ${p.qty <= 0 ? "text-danger-700" : ""}`}>{t.inStock.replace("{qty}", `${formatQty(p.qty, locale)}${p.weighed ? ` ${p.uom}` : ""}`)}</span>}</span>
                  <span className="font-bold tabular-nums text-brand-700"><bdi>{money(p.price)}</bdi>{p.weighed && <span className="text-xs font-normal text-ink-500"> / {p.uom}</span>}</span>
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
                    <button type="button" aria-label={t.less} onClick={() => setLine(i, { qty: stepQty(l, -1) })} className="size-7 rounded-lg ring-1 ring-sand-200 hover:bg-sand-100">−</button>
                    <QtyInput value={l.qty} label={t.qty} onChange={(qty) => setLine(i, { qty })} />
                    <button type="button" aria-label={t.more} onClick={() => setLine(i, { qty: stepQty(l, 1) })} className="size-7 rounded-lg ring-1 ring-sand-200 hover:bg-sand-100">+</button>
                    <span>{l.weighed ? `${l.uom} ` : ""}× <bdi>{money(l.price)}</bdi></span>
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
                <span><span className="font-medium">{customer.name}</span>{customer.ice && <span className="block text-xs text-ink-500" dir="ltr">ICE {customer.ice}</span>}
                  {customer.balance > 0 && <span className="block text-xs font-semibold text-danger-700">{t.credit.owes} <bdi>{money(customer.balance)}</bdi></span>}</span>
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
                        {c.name}<span className="ms-2 text-xs text-ink-500">{[c.ice && `ICE ${c.ice}`, c.phone, c.city, c.balance > 0 && money(c.balance)].filter(Boolean).join(" · ")}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {adding
                  ? <NewCustomer t={t} locale={locale} session={session} initial={customerQuery} onCancel={() => setAdding(false)}
                    onCreated={(c) => { setCustomer(c); setAdding(false); setCustomerHits([]); }} />
                  : <button type="button" onClick={() => { setAdding(true); setCustomerHits([]); }} className="mt-2 text-sm font-semibold text-brand-700 hover:underline">+ {t.newCustomer}</button>}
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
            {usable.map((m) => (
              <div key={m.id} className="flex items-center gap-2">
                <span className="w-28 text-sm font-medium">{label(m)}</span>
                <input inputMode="decimal" dir="ltr" value={amounts[m.id] ?? ""} placeholder="0" aria-label={label(m)} data-pay={m.type}
                  onChange={(e) => setAmounts((a) => ({ ...a, [m.id]: e.target.value }))} className={`${inputClass} flex-1`} />
                <button type="button" onClick={() => fill(m)} disabled={total <= 0}
                  className="rounded-xl px-3 py-2 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">{m.type === "pay_later" ? t.credit.rest : t.exact}</button>
              </div>
            ))}
          </div>
          {!customer && methods.some((m) => m.type === "pay_later") && <p className="text-xs text-ink-500">{t.credit.chooseCustomer}</p>}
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

/** A quantity typed freely ("0,5" passes through "0" and "0,"): the line changes once it is a positive number. */
function QtyInput({ value, label, onChange }: { value: number; label: string; onChange: (qty: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input inputMode="decimal" dir="ltr" value={draft ?? value} aria-label={label}
      onFocus={(e) => e.target.select()} onBlur={() => setDraft(null)}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      onChange={(e) => {
        setDraft(e.target.value);
        const q = parseAmount(e.target.value);
        if (Number.isFinite(q) && q > 0) onChange(q);
      }}
      className="w-16 rounded-lg px-2 py-1 text-center text-sm ring-1 ring-sand-200" />
  );
}

/** Name and phone of a new customer. Not a form of its own: it sits inside the sale's form. */
function NewCustomer({ t, locale, session, initial, onCreated, onCancel }: {
  t: Dictionary["pos"]; locale: Locale; session: number; initial: string; onCreated: (c: CustomerHit) => void; onCancel: () => void;
}) {
  const typedPhone = /^[\d\s+]+$/.test(initial.trim());
  const [name, setName] = useState(typedPhone ? "" : initial.trim());
  const [phone, setPhone] = useState(typedPhone ? initial.trim() : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const r = await createCustomer(locale, session, name, phone);
    setBusy(false);
    if (r.customer) onCreated(r.customer);
    else setError(r.error ?? "");
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); void save(); } };
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-xl bg-sand-50 p-3">
      <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={enter} autoFocus maxLength={128} placeholder={t.customerName} aria-label={t.customerName} className={inputClass} />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={enter} type="tel" dir="ltr" maxLength={32} placeholder={t.customerPhone} aria-label={t.customerPhone} className={`${inputClass} rtl:text-end`} />
      {error && <p role="alert" className="text-sm text-danger-700">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" onClick={save} disabled={busy || !name.trim()}>{busy ? t.working : t.addCustomer}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t.cancel}</Button>
      </div>
    </div>
  );
}
