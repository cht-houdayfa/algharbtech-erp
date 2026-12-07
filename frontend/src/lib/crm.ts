import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

export type LeadCard = {
  id: number; name: string; company: string; revenue: number; probability: number;
  deadline: string | false; late: boolean; user: string;
};
export type StageColumn = { id: number; name: string; won: boolean; count: number; revenue: number; cards: LeadCard[] };
export type Pipeline = { source: "odoo" | "demo"; stages: StageColumn[] };
export type LeadStatus = "pending" | "won" | "lost";
export type LeadQuotation = { id: number; name: string; state: string; total: number; date: string };
export type LeadDetail = LeadCard & {
  source: "odoo" | "demo"; contact: string; email: string; phone: string; partnerId: number | false; ice: string;
  status: LeadStatus; stageId: number; lostReason: string; notes: string; created: string;
  stages: { id: number; name: string; won: boolean }[]; lostReasons: { id: number; name: string }[];
  quotations: LeadQuotation[];
};

export async function getPipeline(locale: Locale, key: string | null, query: string, mine: boolean): Promise<Pipeline> {
  if (!odooConfigured() || !key) return { source: "demo", stages: demoStages(query) };
  const stages = await odoo<StageColumn[]>(key, "crm.lead", "algharb_pipeline", { query: query.slice(0, 100), mine }, locale);
  return { source: "odoo", stages };
}

export async function getLead(locale: Locale, key: string | null, id: number): Promise<LeadDetail | null> {
  if (!odooConfigured() || !key) return demoLead(id);
  const found = await odoo<number>(key, "crm.lead", "search_count", {
    domain: [["id", "=", id], ["type", "=", "opportunity"], ["active", "in", [true, false]]],
  });
  if (!found) return null;
  const detail = await odoo<Omit<LeadDetail, "source">>(key, "crm.lead", "algharb_detail", { ids: [id] }, locale);
  return { ...detail, source: "odoo" };
}

/** Total expected revenue weighted by each opportunity's probability, for the open stages. */
export function weighted(stages: StageColumn[]): number {
  return stages.filter((s) => !s.won).flatMap((s) => s.cards).reduce((sum, c) => sum + (c.revenue * c.probability) / 100, 0);
}

// ------------------------------------------------------------------ demo data
const DEMO_STAGES: [number, string, boolean][] = [[1, "New", false], [2, "Qualified", false], [3, "Proposition", false], [4, "Won", true]];
const DEMO: (LeadCard & { stage: number })[] = [
  { id: 1, stage: 1, name: "ERP pour 3 dépôts", company: "Souk Pro SARL", revenue: 180000, probability: 10, deadline: "2026-12-20", late: false, user: "Salma" },
  { id: 2, stage: 2, name: "Paie 45 salariés", company: "Oasis Agro SA", revenue: 54000, probability: 30, deadline: "2026-12-15", late: false, user: "Salma" },
  { id: 3, stage: 3, name: "Migration Sage → ERP", company: "Atlas Logistique", revenue: 96000, probability: 60, deadline: "2027-01-15", late: false, user: "Salma" },
  { id: 4, stage: 4, name: "Contrat support annuel", company: "Sahara Transport", revenue: 30000, probability: 100, deadline: "2026-12-10", late: false, user: "Salma" },
];

function demoStages(query: string): StageColumn[] {
  const q = query.trim().toLowerCase();
  return DEMO_STAGES.map(([id, name, won]) => {
    const cards = DEMO.filter((c) => c.stage === id && (!q || `${c.name} ${c.company}`.toLowerCase().includes(q)));
    return { id, name, won, count: cards.length, revenue: cards.reduce((s, c) => s + c.revenue, 0), cards };
  });
}

function demoLead(id: number): LeadDetail | null {
  const c = DEMO.find((d) => d.id === id);
  if (!c) return null;
  return {
    ...c, source: "demo", contact: "", email: "", phone: "", partnerId: false, ice: "",
    status: c.stage === 4 ? "won" : "pending", stageId: c.stage, lostReason: "", notes: "", created: "2026-12-01",
    stages: DEMO_STAGES.map(([sid, name, won]) => ({ id: sid, name, won })), lostReasons: [], quotations: [],
  };
}
