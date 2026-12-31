/** Request types that ask for money, not dates (algharb_requests_ma). */
export const isMoneyCode = (code: string) => code === "advance" || code === "loan";
