export const locales = ["ar", "fr", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "ar";

export const isLocale = (value: string): value is Locale =>
  (locales as readonly string[]).includes(value);

export const localeMeta: Record<Locale, { dir: "rtl" | "ltr"; intl: string; label: string }> = {
  ar: { dir: "rtl", intl: "ar-MA", label: "العربية" },
  fr: { dir: "ltr", intl: "fr-MA", label: "Français" },
  en: { dir: "ltr", intl: "en-MA", label: "English" },
};
