import Link from "next/link";
import { Badge, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Cheque, ChequeState } from "@/lib/school";

/** Moroccan banks, suggested when a cheque is recorded (any other name can be typed). */
export const BANKS = [
  "Attijariwafa bank", "Bank of Africa (BMCE)", "Banque Populaire", "CIH Bank", "Crédit Agricole du Maroc", "Société Générale Maroc",
  "BMCI", "Crédit du Maroc", "Al Barid Bank", "CFG Bank", "Arab Bank", "Citibank Maghreb", "Umnia Bank", "Bank Assafa", "Al Akhdar Bank",
  "Bank Al Yousr", "Dar Al Amane",
];

type NavKey = "due" | "portfolio" | "deposited" | "bounced" | "all" | "deposits" | "plans";

/** To deposit | Portfolio | Deposited | Bounced | All | Deposit slips | Payment plans, under the "Cheques" tab. */
export function ChequesNav({ dict, locale, active }: { dict: Dictionary; locale: Locale; active: NavKey }) {
  const k = dict.school.cheques;
  const items: [NavKey, string][] = [
    ["due", "/school/cheques"], ["portfolio", "/school/cheques?status=portfolio"], ["deposited", "/school/cheques?status=deposited"],
    ["bounced", "/school/cheques?status=bounced"], ["all", "/school/cheques?status=all"], ["deposits", "/school/cheques/deposits"],
    ["plans", "/school/cheques/plans"],
  ];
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

const TONES: Record<ChequeState, Tone> = { portfolio: "brand", deposited: "success", bounced: "danger", returned: "neutral", cancelled: "neutral" };

export function ChequeBadge({ dict, cheque }: { dict: Dictionary; cheque: Pick<Cheque, "state" | "open_bounce"> }) {
  const k = dict.school.cheques;
  if (cheque.state === "bounced" && !cheque.open_bounce) return <Badge tone="warning">{k.settledBadge}</Badge>;
  return <Badge tone={TONES[cheque.state]}>{k.states[cheque.state]}</Badge>;
}
