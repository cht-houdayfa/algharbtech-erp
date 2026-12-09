// Pure: the Moroccan filing and payment obligations shown on the dashboard, with their status,
// built from what each module reports. A module the user cannot read gives null and its items are left out.

export type ObligationStatus = "done" | "todo" | "overdue" | "upcoming";
export type ObligationKey = "vat" | "cnss" | "payroll" | "isInstalment" | "ir9421" | "paymentDelays";
export type Obligation = {
  key: ObligationKey; due: string; status: ObligationStatus; href: string; amount?: number;
  /** "YYYY-MM" month, "YYYY-Qn" quarter or "YYYY" year the obligation is about. */
  period: string;
};

export type ObligationInputs = {
  vat: null | {
    periodicity: "monthly" | "quarterly"; suggested: { year: number; period: number; id: number | false };
    returns: { id: number; state: string; deadline: string; due: number }[];
  };
  cnss: null | { month: string | false; state: string; id: number }[];
  payroll: null | { counts: { draft: number; done: number; to_create: number }; totalIr: number };
  isReturn: null | { id: number; instalments: { date_due: string; amount: number }[] };
  ir9421: null | { year: number; state: string; id: number }[];
  /** Quarterly payment delays declarations (law 69-21); left out when the module is not there. */
  paymentDelays?: null | { id: number; year: number; quarter: number; state: string; total_fine: number; declaration_required: boolean }[];
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** Last day of a month (1-12), months beyond 12 roll into the next year. */
function monthEnd(year: number, month: number) {
  const y = year + Math.floor((month - 1) / 12);
  const m = ((month - 1) % 12) + 1;
  return isoDate(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

function status(done: boolean, due: string, today: string): ObligationStatus {
  if (done) return "done";
  return today > due ? "overdue" : "todo";
}

export function buildObligations(input: ObligationInputs, today: string): Obligation[] {
  const [y, m] = today.split("-").map(Number);
  const prev = m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
  const prevKey = `${prev.year}-${pad(prev.month)}`;
  const items: Obligation[] = [];

  if (input.vat) {
    const { suggested, periodicity, returns } = input.vat;
    const row = returns.find((r) => r.id === suggested.id);
    const lastMonth = periodicity === "quarterly" ? suggested.period * 3 : suggested.period;
    const due = row?.deadline || monthEnd(suggested.year, lastMonth + 1);
    items.push({
      key: "vat", due, status: status(row?.state === "done", due, today), amount: row?.due,
      href: row ? `/vat/${row.id}` : "/vat",
      period: periodicity === "quarterly" ? `${suggested.year}-Q${suggested.period}` : `${suggested.year}-${pad(suggested.period)}`,
    });
  }

  if (input.cnss) {
    const due = isoDate(y, m, 10);
    const row = input.cnss.find((r) => r.month && r.month.startsWith(prevKey));
    items.push({
      key: "cnss", due, status: status(row?.state === "generated", due, today),
      href: row ? `/payroll/cnss/${row.id}` : "/payroll/cnss", period: prevKey,
    });
  }

  if (input.payroll) {
    // Last month's IR withheld is paid to the DGI before the end of this month.
    const due = monthEnd(y, m);
    const { draft, done, to_create } = input.payroll.counts;
    items.push({
      key: "payroll", due, status: status(done > 0 && draft === 0 && to_create === 0, due, today),
      amount: input.payroll.totalIr, href: `/payroll?period=${prevKey}`, period: prevKey,
    });
  }

  if (input.isReturn) {
    const next = input.isReturn.instalments.find((i) => i.date_due >= today);
    if (next) {
      items.push({ key: "isInstalment", due: next.date_due, status: "upcoming", amount: next.amount,
        href: `/corporate-tax/${input.isReturn.id}`, period: next.date_due.slice(0, 4) });
    }
  }

  // The annual salaries declaration is shown from January until it is generated (deadline end of February).
  if (input.ir9421 && m <= 3) {
    const due = monthEnd(y, 2);
    const row = input.ir9421.find((r) => r.year === y - 1);
    const generated = row?.state === "generated";
    if (!(generated && m === 3)) {
      items.push({ key: "ir9421", due, status: status(generated, due, today),
        href: row ? `/payroll/ir/${row.id}` : "/payroll/ir", period: String(y - 1) });
    }
  }

  // Payment delays of the last ended quarter: shown during its filing month, and afterwards while a required one is not filed.
  if (input.paymentDelays) {
    const q = Math.floor((m - 1) / 3);
    const quarter = q === 0 ? { year: y - 1, q: 4 } : { year: y, q };
    const due = monthEnd(quarter.year, quarter.q * 3 + 1);
    const row = input.paymentDelays.find((r) => r.year === quarter.year && r.quarter === quarter.q);
    const filed = row?.state === "filed";
    if (today <= due || (row?.declaration_required && !filed)) {
      items.push({ key: "paymentDelays", due, status: status(filed, due, today), amount: row?.total_fine,
        href: row ? `/payment-delays/${row.id}` : "/payment-delays", period: `${quarter.year}-Q${quarter.q}` });
    }
  }

  const rank: Record<ObligationStatus, number> = { overdue: 0, todo: 1, upcoming: 2, done: 3 };
  return items.sort((a, b) => rank[a.status] - rank[b.status] || a.due.localeCompare(b.due));
}
