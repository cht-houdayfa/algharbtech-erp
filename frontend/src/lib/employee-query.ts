// Pure helpers of the employee lists (search, filters and pages kept in the address). No server-only code.

export const EMPLOYEE_PAGE_SIZE = 50;
export const PHONE_FILTERS = ["", "off", "on", "registered"] as const;

export type EmployeeFilters = {
  q?: string; department_id?: number; schedule?: string; phone?: string; no_code?: boolean;
  account?: string;
};

/** The states of an employee's account, on the self-service screen. */
export const ACCOUNT_FILTERS = ["none", "invited", "active"] as const;

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
const positive = (value: string) => (/^[1-9]\d{0,9}$/.test(value) ? Number(value) : 0);

/** The filters asked for in the address; anything unexpected is ignored. */
export function parseEmployeeSearch(sp: Search): { filters: EmployeeFilters; page: number } {
  const filters: EmployeeFilters = {};
  const q = one(sp.q).trim().slice(0, 100);
  if (q) filters.q = q;
  const department = positive(one(sp.dept));
  if (department) filters.department_id = department;
  const hours = one(sp.hours);
  if (hours === "default" || positive(hours)) filters.schedule = hours;
  const phone = one(sp.phone);
  if (phone && (PHONE_FILTERS as readonly string[]).includes(phone)) filters.phone = phone;
  if (one(sp.nocode) === "1") filters.no_code = true;
  const account = one(sp.account);
  if ((ACCOUNT_FILTERS as readonly string[]).includes(account)) filters.account = account;
  return { filters, page: positive(one(sp.page)) || 1 };
}

/** The address of a list with these filters; the first page and empty filters are left out. */
export function employeeHref(base: string, filters: EmployeeFilters, page = 1) {
  const sp = new URLSearchParams();
  if (filters.q) sp.set("q", filters.q);
  if (filters.department_id) sp.set("dept", String(filters.department_id));
  if (filters.schedule) sp.set("hours", filters.schedule);
  if (filters.phone) sp.set("phone", filters.phone);
  if (filters.no_code) sp.set("nocode", "1");
  if (filters.account) sp.set("account", filters.account);
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

/** A spreadsheet file of text cells, separated by semicolons, that Excel opens in any language. */
export function sheetCsv(rows: string[][]) {
  const cell = (value: string) => {
    // Digits stay text so that a phone number keeps its first zero; nothing typed by a person runs as a formula.
    if (/^0\d+$/.test(value)) return `="${value}"`;
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
