"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { createProject, searchProjectCustomers, type CustomerHit, type ProjectFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** A new project: its name, customer, budget of hours, hourly rate and dates. */
export function ProjectForm({ t, locale }: { t: Dictionary["projects"]; locale: Locale }) {
  const f = t.form;
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(createProject, {});
  const v = state.values ?? {};
  const [customer, setCustomer] = useState<CustomerHit | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const request = useRef(0);
  const listId = useId();
  useEffect(() => {
    if (query.trim().length < 2) return;
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const found = await searchProjectCustomers(locale, query);
      if (id === request.current) setHits(found);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, locale]);
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="customer" value={customer?.id ?? ""} />
      <Card className="xl:col-span-2">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Field label={f.name}><input name="name" required maxLength={128} defaultValue={v.name ?? ""} placeholder={f.namePlaceholder} className={inputClass} /></Field>
          </div>
          <div className="md:col-span-2">
            <Field label={f.customer} help={f.customerHelp}>
              {customer ? (
                <span className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5 text-sm">
                  <span><span className="font-medium">{customer.name}</span>{customer.ice && <span className="ms-2 text-xs text-ink-500"><bdi dir="ltr">ICE {customer.ice}</bdi></span>}</span>
                  <button type="button" onClick={() => { setCustomer(null); setQuery(""); setHits([]); }} className="text-xs text-danger-700 hover:underline">{f.remove}</button>
                </span>
              ) : (
                <span className="relative block">
                  <input value={query} onChange={(e) => { setQuery(e.target.value); if (e.target.value.trim().length < 2) setHits([]); }}
                    placeholder={f.customerPlaceholder} className={inputClass} role="combobox" aria-controls={listId} aria-expanded={hits.length > 0} />
                  {hits.length > 0 && (
                    <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full rounded-xl bg-white p-1 shadow-lg ring-1 ring-sand-200">
                      {hits.map((c) => (
                        <li key={c.id} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); setCustomer(c); setHits([]); }}
                          className="cursor-pointer rounded-lg px-3 py-2 text-sm hover:bg-sand-100">
                          {c.name}<span className="ms-2 text-xs text-ink-500">{[c.ice && `ICE ${c.ice}`, c.city].filter(Boolean).join(" · ")}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </span>
              )}
            </Field>
          </div>
          <Field label={f.hours} help={f.hoursHelp}><input name="hours" inputMode="decimal" dir="ltr" defaultValue={v.hours ?? ""} placeholder="0" className={inputClass} /></Field>
          <Field label={f.rate} help={f.rateHelp}><input name="rate" inputMode="decimal" dir="ltr" defaultValue={v.rate ?? ""} placeholder="0" className={inputClass} /></Field>
          <Field label={f.start}><input name="start" type="date" dir="ltr" defaultValue={v.start ?? ""} className={inputClass} /></Field>
          <Field label={f.deadline}><input name="deadline" type="date" dir="ltr" defaultValue={v.deadline ?? ""} className={inputClass} /></Field>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-500">{f.help}</p>
          <ErrorNote t={t} error={state.error} />
          <Button disabled={pending}>{pending ? f.working : f.create}</Button>
        </div>
      </Card>
    </form>
  );
}
