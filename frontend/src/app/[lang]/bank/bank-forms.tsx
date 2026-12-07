"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { BankLine, Candidate } from "@/lib/bank";
import { formatDate, formatMAD } from "@/lib/format";
import { bankFees, findCandidates, importStatement, matchLine, undoLine, type BankState } from "./actions";

type T = Dictionary["bank"];
type Common = { t: T; locale: Locale; journal: number };

function Hidden({ locale, journal, line }: { locale: Locale; journal: number; line?: number }) {
  return (
    <>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="journal" value={journal} />
      {line !== undefined && <input type="hidden" name="line" value={line} />}
    </>
  );
}

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const done = useSearchParams().get("done");
  if (done !== "matched" && done !== "undone") return null;
  return (
    <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">
      {done === "matched" ? t.matchedBanner : t.undoneBanner}
    </p>
  );
}

export function ImportForm({ t, locale, journal }: Common) {
  const [state, action, pending] = useActionState<BankState, FormData>(importStatement, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden locale={locale} journal={journal} />
      <Field label={t.file} help={t.fileHelp}>
        <input name="file" type="file" required accept=".csv,text/csv,text/plain" className={`${inputClass} file:me-3 file:rounded-lg file:border-0 file:bg-sand-100 file:px-3 file:py-1`} />
      </Field>
      <Button disabled={pending}>{pending ? t.importing : t.import}</Button>
      {state.created !== undefined && (
        <p role="status" className="rounded-xl bg-success-100 px-3 py-2 text-sm text-success-700">
          {t.imported.replace("{created}", String(state.created)).replace("{skipped}", String(state.skipped ?? 0))}
        </p>
      )}
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

function CandidateOption({ c, t, locale, checked, onChange, exact }: {
  c: Candidate; t: T; locale: Locale; checked: boolean; onChange: () => void; exact: boolean;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ${checked ? "bg-brand-50 ring-brand-600" : "ring-sand-200 hover:bg-sand-50"}`}>
      <input type="radio" name="aml" value={c.id} checked={checked} onChange={onChange} className="mt-1" />
      <span className="flex flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span>
          <span className="font-semibold"><bdi>{c.move_name}</bdi></span>
          {c.ref && <span className="text-ink-500"> · <bdi>{c.ref}</bdi></span>}
          <span className="block text-ink-500">
            {c.partner}{c.due ? ` · ${t.due.replace("{date}", formatDate(c.due, locale))}` : ""}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {exact && <Badge tone="success">{t.exact}</Badge>}
          <span className="font-semibold tabular-nums"><bdi>{formatMAD(c.residual, locale)}</bdi></span>
        </span>
      </span>
    </label>
  );
}

export function OpenLine({ t, locale, journal, line }: Common & { line: BankLine }) {
  const suggestions = line.candidates ?? [];
  const [selected, setSelected] = useState<number | null>(suggestions[0]?.id ?? null);
  const [matchState, match, matching] = useActionState<BankState, FormData>(matchLine, {});
  const [feeState, fee, booking] = useActionState<BankState, FormData>(bankFees, {});
  const [found, search, searching] = useActionState<BankState, FormData>(findCandidates, {});
  const extra = (found.candidates ?? []).filter((c) => !suggestions.some((s) => s.id === c.id));
  const incoming = line.amount > 0;
  const partial = Math.abs(line.residual - Math.abs(line.amount)) > 0.005;
  const isExact = (c: Candidate) => Math.abs(c.residual - line.residual) < 0.005;

  return (
    <article className="rounded-card bg-white p-5 ring-1 ring-sand-200">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-ink-500">{formatDate(line.date, locale)} · {incoming ? t.moneyIn : t.moneyOut}</p>
          <h3 className="mt-1 font-semibold"><bdi>{line.label}</bdi></h3>
        </div>
        <div className="text-end">
          <p className={`text-lg font-bold tabular-nums ${incoming ? "text-success-700" : "text-danger-700"}`}>
            <bdi>{formatMAD(line.amount, locale)}</bdi>
          </p>
          {partial && <p className="text-xs text-ink-500">{t.left.replace("{amount}", formatMAD(line.residual, locale))}</p>}
        </div>
      </header>

      <form action={match} className="flex flex-col gap-2">
        <Hidden locale={locale} journal={journal} line={line.id} />
        <p className="text-sm font-medium text-ink-700">{t.suggestions}</p>
        {suggestions.length + extra.length === 0 && <p className="text-sm text-ink-500">{t.noSuggestion}</p>}
        {[...suggestions, ...extra].map((c) => (
          <CandidateOption key={c.id} c={c} t={t} locale={locale} checked={selected === c.id}
            onChange={() => setSelected(c.id)} exact={isExact(c)} />
        ))}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button disabled={matching || selected === null}>{matching ? t.matching : t.match}</Button>
          {!incoming && (
            <Button type="submit" formAction={fee} variant="secondary" disabled={booking}>{t.bankFees}</Button>
          )}
        </div>
        <ErrorText t={t} error={matchState.error ?? feeState.error} />
      </form>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-brand-700">{t.search}</summary>
        <form action={search} className="mt-2 flex gap-2">
          <Hidden locale={locale} journal={journal} line={line.id} />
          <input name="q" placeholder={t.searchPlaceholder} aria-label={t.search} className={`${inputClass} flex-1`} />
          <Button variant="secondary" disabled={searching}>{t.searchButton}</Button>
        </form>
        {found.candidates && found.candidates.length === 0 && <p className="mt-2 text-ink-500">{t.noResult}</p>}
        <ErrorText t={t} error={found.error} />
      </details>
    </article>
  );
}

export function UndoButton({ t, locale, journal, line }: Common & { line: number }) {
  const [state, action, pending] = useActionState<BankState, FormData>(undoLine, {});
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <Hidden locale={locale} journal={journal} line={line} />
      <Button variant="ghost" disabled={pending}>{t.undo}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
