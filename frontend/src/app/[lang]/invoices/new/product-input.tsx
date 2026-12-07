"use client";

import { useEffect, useId, useRef, useState } from "react";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD, formatQty } from "@/lib/format";
import { searchProducts, type ProductHit } from "@/lib/product-actions";

/**
 * The description of a document line, with product suggestions while typing.
 * Picking a product links the line to it; typing again makes it free text.
 */
export function ProductInput({ t, locale, usage, value, linked, onText, onPick }: {
  t: Dictionary["invoice"]; locale: Locale; usage: "sale" | "purchase"; value: string; linked: boolean;
  onText: (text: string) => void; onPick: (hit: ProductHit) => void;
}) {
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState<string | null>(null);
  const listId = useId();
  const request = useRef(0);

  useEffect(() => {
    if (query === null || query.trim().length < 2) return;
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const found = await searchProducts(locale, query, usage);
      if (id === request.current) {
        setHits(found);
        setActive(0);
        setOpen(found.length > 0);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, locale, usage]);

  const pick = (hit: ProductHit) => {
    onPick(hit);
    setOpen(false);
    setQuery(null);
  };

  return (
    <div className="relative">
      <input
        className={`${inputClass} ${linked ? "ring-brand-600" : ""}`}
        value={value}
        placeholder={t.productSearch}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={(e) => {
          onText(e.target.value);
          setQuery(e.target.value);
          if (e.target.value.trim().length < 2) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
          if (e.key === "Escape") setOpen(false);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {linked && <span className="absolute -top-2 end-3 rounded bg-brand-600 px-1.5 text-[10px] font-semibold text-white">{t.linked}</span>}
      {open && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full min-w-72 overflow-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-sand-200">
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm ${i === active ? "bg-brand-50" : ""}`}>
              <span>
                <span className="font-medium">{h.name}</span>
                {h.code && <span className="block text-xs text-ink-500"><bdi>{h.code}</bdi></span>}
              </span>
              <span className="text-end">
                <span className="block font-semibold tabular-nums"><bdi>{formatMAD(h.price, locale)}</bdi></span>
                {h.qty !== null && (
                  <span className={`block text-xs ${h.qty > 0 ? "text-ink-500" : "text-danger-700"}`}>
                    {t.inStock.replace("{qty}", formatQty(h.qty, locale))}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
