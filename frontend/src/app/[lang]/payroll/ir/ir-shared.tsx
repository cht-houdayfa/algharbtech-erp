import Link from "next/link";
import { Badge } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { DeclarantField, IrRow } from "@/lib/declarations";

type T = Dictionary["declarations"];

export function IrState({ t, state }: { t: T; state: IrRow["state"] }) {
  return <Badge tone={state === "generated" ? "success" : state === "computed" ? "brand" : "neutral"}>{t.ir.states[state]}</Badge>;
}

/** Company details the DGI file needs, with a link to Settings where they are entered. */
export function MissingDeclarant({ t, locale, missing }: { t: T; locale: Locale; missing: DeclarantField[] }) {
  if (missing.length === 0) return null;
  return (
    <div className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
      <p className="font-semibold">{t.ir.missingTitle}</p>
      <p className="mt-1">{missing.map((f) => t.ir.fields[f]).join(" · ")}</p>
      <Link href={`/${locale}/settings`} className="mt-2 inline-block font-semibold underline">{t.ir.completeSettings}</Link>
    </div>
  );
}
