/** Request types that ask for money to be repaid over months (algharb_requests_ma). */
export const isMoneyCode = (code: string) => code === "advance" || code === "loan";

/** Types whose approval chain can depend on an amount. */
export const hasAmount = (code: string) => isMoneyCode(code) || code === "expense";

export const EXPENSE_CATEGORIES = ["transport", "meals", "lodging", "supplies", "phone", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** 17.5 → "17:30" */
export const clockTime = (hours: number) => {
  const minutes = Math.round(hours * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
