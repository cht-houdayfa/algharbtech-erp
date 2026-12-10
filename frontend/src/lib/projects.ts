import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";

// Projects and timesheets, served by the algharb_project_ma addon. No demo data: it needs Odoo.

export type ProjectRow = {
  id: number; name: string; active: boolean; customer: { id: number; name: string } | false; manager: string;
  tasks: number; open_tasks: number; allocated: number; rate: number; start: string | false; deadline: string | false;
  currency: string; hours: number; cost: number; unbilled_hours: number; unbilled_amount: number; invoiced: number;
};
export type TaskRow = {
  id: number; name: string; stage_id: number; state: string; done: boolean; users: { id: number; name: string }[];
  deadline: string | false; allocated: number; spent: number; priority: boolean; description: string;
};
export type TimesheetRow = {
  id: number; date: string; hours: number; employee: string; task: { id: number; name: string } | false;
  description: string; cost: number; invoice: { id: number; name: string } | false;
};
export type Project = ProjectRow & {
  stages: { id: number; name: string; fold: boolean }[]; task_list: TaskRow[]; timesheets: TimesheetRow[];
  users: { id: number; name: string }[]; employees: { id: number; name: string; hourly_cost: number | null }[];
  my_employee: { id: number; name: string } | false; can_manage: boolean; can_invoice: boolean;
};

export function listProjects(locale: Locale, key: string, query: string, status: "open" | "archived") {
  return odoo<{ rows: ProjectRow[]; can_manage: boolean; currency: string }>(key, "project.project", "algharb_projects", { query, status }, locale);
}

export function getProject(locale: Locale, key: string, id: number) {
  return odoo<Project>(key, "project.project", "algharb_project_detail", { ids: [id] }, locale);
}
