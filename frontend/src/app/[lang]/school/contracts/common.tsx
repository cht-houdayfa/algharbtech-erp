import Link from "next/link";
import { Badge } from "@/components/ui";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionaryFor, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import type { ContractContent, ContractState, Named } from "@/lib/school";

/** Contracts | Clauses | Fees | Documents, under the "Contracts" tab. */
export function ContractsNav({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: "contracts" | "clauses" | "fees" | "documents" }) {
  const k = dict.school.contracts;
  const items = [["contracts", "/school/contracts"], ["clauses", "/school/contracts/clauses"], ["fees", "/school/fees"], ["documents", "/school/documents"]] as const;
  return (
    <nav className="mb-5 flex flex-wrap gap-1 text-sm" aria-label={k.title}>
      {items.map(([key, href]) => (
        <Link key={key} href={`/${locale}${href}`} aria-current={active === key ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 ${active === key ? "bg-white font-semibold shadow-sm ring-1 ring-sand-200" : "text-ink-500 hover:text-ink-900"}`}>
          {k.nav[key]}
        </Link>
      ))}
    </nav>
  );
}

/** School years as links (?year=). */
export function YearLinks({ years, current, base }: { years: Named[]; current: number; base: string }) {
  if (years.length < 2) return null;
  return (
    <nav className="mb-4 flex flex-wrap gap-1 text-sm">
      {years.map((y) => (
        <Link key={y.id} href={`${base}?year=${y.id}`} aria-current={current === y.id ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 ${current === y.id ? "bg-white font-semibold shadow-sm ring-1 ring-sand-200" : "text-ink-500 hover:text-ink-900"}`}><bdi>{y.name}</bdi></Link>
      ))}
    </nav>
  );
}

export function ContractBadge({ dict, state }: { dict: Dictionary; state: ContractState | null }) {
  const k = dict.school.contracts.states;
  if (!state) return <Badge tone="neutral">{k.none}</Badge>;
  return <Badge tone={state === "signed" ? "success" : state === "sent" ? "warning" : "neutral"}>{k[state]}</Badge>;
}

/** The contract as issued: parties, the pupil's fees and the clauses (same for the office and the family). */
type ContractViewProps = {
  dict: Dictionary; locale: Locale; c: ContractContent; clauses: string; hash: string;
  signed?: { name: string; on: string | null; method: "portal" | "paper" | null } | null;
};

/** The contract as the family received it: in its own language (and direction), whatever the reader's. */
export async function ContractView({ lang, ...props }: ContractViewProps & { lang?: string }) {
  if (lang && isLocale(lang) && lang !== props.locale) {
    return <ContractBody {...props} dict={await getDictionaryFor(lang)} locale={lang} />;
  }
  return <ContractBody {...props} />;
}

function ContractBody({ dict, locale, c, clauses, hash, signed }: ContractViewProps) {
  const k = dict.school.contracts;
  return (
    <article lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5 text-sm">
      <header className="text-center">
        <h2 className="text-xl font-bold">{k.docTitle}</h2>
        <p className="text-ink-500">{k.schoolYear} <bdi>{c.year}</bdi></p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><p className="text-xs text-ink-500">{k.school}</p><p className="font-semibold">{c.school}</p>
          {c.school_address && <p className="text-ink-500">{c.school_address}</p>}</div>
        <div><p className="text-xs text-ink-500">{k.family}</p><p className="font-semibold">{c.guardian}{c.guardian_relation && <span className="font-normal text-ink-500"> ({c.guardian_relation})</span>}</p>
          {c.guardian_cin && <p className="text-ink-500">CIN <bdi dir="ltr">{c.guardian_cin}</bdi></p>}
          {c.guardian_phone && <p className="text-ink-500"><bdi dir="ltr">{c.guardian_phone}</bdi></p>}
          {c.guardian2 && <p className="font-semibold">{c.guardian2}{c.guardian2_relation && <span className="font-normal text-ink-500"> ({c.guardian2_relation})</span>}</p>}</div>
      </div>
      <p><span className="text-ink-500">{k.pupil}:</span> <span className="font-semibold">{c.pupil}</span>
        {c.class && <> · <bdi>{c.class}</bdi></>}{c.level && <> · {c.level}</>}{c.massar && <> · <span dir="ltr">{c.massar}</span></>}</p>
      <div>
        <h3 className="mb-2 font-semibold">{k.fees}</h3>
        <div className="overflow-x-auto">
          <table className="w-full">
            <tbody className="divide-y divide-sand-100">
              {c.fees.map((f) => (
                <tr key={f.kind + f.label}><td className="py-1.5">{f.label}</td>
                  <td className="py-1.5 text-end font-semibold tabular-nums"><bdi>{formatMoney(f.amount, c.currency, locale)}</bdi></td>
                  <td className="py-1.5 ps-3 text-ink-500">{f.period}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {c.reductions.length > 0 && <ul className="mt-2 list-disc ps-5 text-ink-500">{c.reductions.map((r) => <li key={r}>{r}</li>)}</ul>}
        {c.insurance && <p className="mt-2"><span className="font-semibold">{k.insurance}:</span> {c.insurance}</p>}
      </div>
      {/* Clauses: HTML built by the server from the school's plain text, sanitised by Odoo. */}
      <div className="contract-clauses flex flex-col gap-2 leading-relaxed [&_h3]:mt-2 [&_h3]:font-semibold" dangerouslySetInnerHTML={{ __html: clauses }} />
      {signed && (
        <p className="rounded-xl bg-success-100 px-4 py-2.5 text-success-700">
          {(signed.method === "paper" ? k.signedPaper : k.signedOnline).replace("{name}", signed.name)}{signed.on && <> · <bdi>{signed.method === "paper" ? formatDate(signed.on, locale) : formatDateTime(signed.on, locale)}</bdi></>}
        </p>
      )}
      <p className="break-all text-xs text-ink-500">{k.fingerprint}: <span dir="ltr">{hash}</span></p>
    </article>
  );
}
